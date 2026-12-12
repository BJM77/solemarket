import { createHash } from 'crypto';
import { getHeapStatistics } from 'v8';
import type { SecurityZone } from './zones';

export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type SecurityEventType =
  | 'rate_limited' | 'denied_access' | 'role_escalation_attempt' | 'oversized_payload'
  | 'lockdown_tripped' | 'lockdown_blocked' | 'manual_lock' | 'manual_unlock'
  | 'memory_anomaly' | 'transfer_volume_exceeded' | 'private_contact_read' | 'private_contact_write'
  | 'invalid_token';

export interface SecurityEvent {
  type: SecurityEventType;
  severity: Severity;
  zone?: SecurityZone;
  path?: string;
  ipHash?: string;
  uid?: string | null;
  bytes?: number;
  detail?: string;
  memory?: { rss: number; heapUsed: number; heapTotal: number; heapLimit?: number };
  at: number;
}

export interface EventSink { write(e: SecurityEvent): Promise<void> }

export class MemoryEventSink implements EventSink {
  events: SecurityEvent[] = [];
  async write(e: SecurityEvent) { this.events.push(e); }
}

/** Salted, truncated hash so raw IPs are never stored. */
export function hashIp(ip: string, salt = process.env.SECURITY_IP_SALT || 'benched-security-v1'): string {
  return createHash('sha256').update(salt + '|' + (ip || 'unknown')).digest('hex').slice(0, 16);
}

export function memorySnapshot(): SecurityEvent['memory'] {
  const m = process.memoryUsage();
  let heapLimit: number | undefined;
  try {
    heapLimit = getHeapStatistics().heap_size_limit;
  } catch { /* edge */ }
  return { rss: m.rss, heapUsed: m.heapUsed, heapTotal: m.heapTotal, heapLimit };
}

/** Default memory anomaly thresholds. */
export const MEMORY_THRESHOLDS = { heapUsedRatio: 0.85, rssBytes: 1.5 * 1024 * 1024 * 1024, cooldownMs: 5 * 60_000 } as const;

export function isMemoryAnomalous(mem: NonNullable<SecurityEvent['memory']>, t = MEMORY_THRESHOLDS): boolean {
  const limit = mem.heapLimit || mem.heapTotal;
  return (limit > 0 && mem.heapUsed / limit >= t.heapUsedRatio) || mem.rss >= t.rssBytes;
}

/**
 * Append-only intrusion log. Writes are throttled (dedupe of repeat low/medium events
 * per type+zone+ip for 60s, and at most 60 writes/minute per instance; critical events
 * always go through) so an attack can't run up Firestore costs.
 */
export class IntrusionDetector {
  private recent = new Map<string, number>();
  private writes: number[] = [];
  private lastMemoryEvent = 0;
  readonly buffer: SecurityEvent[] = [];

  constructor(private sink: EventSink, private now: () => number = Date.now, private maxPerMinute = 60) {}

  async record(e: Omit<SecurityEvent, 'at'>): Promise<boolean> {
    const at = this.now();
    const ev: SecurityEvent = { ...e, at };
    if (ev.detail) ev.detail = ev.detail.slice(0, 500);
    if (ev.path) ev.path = ev.path.slice(0, 200);
    this.buffer.push(ev);
    if (this.buffer.length > 200) this.buffer.shift();

    if (ev.severity !== 'critical') {
      const key = `${ev.type}|${ev.zone || ''}|${ev.ipHash || ''}`;
      const last = this.recent.get(key) || 0;
      if (at - last < 60_000 && (ev.severity === 'low' || ev.severity === 'medium')) return false;
      this.recent.set(key, at);
      if (this.recent.size > 5000) this.recent.clear();
      this.writes = this.writes.filter((t) => t > at - 60_000);
      if (this.writes.length >= this.maxPerMinute) return false;
    }
    this.writes.push(at);
    try { await this.sink.write(ev); } catch (err) { console.error('[security] event write failed', err); }
    if (ev.severity === 'critical' || ev.severity === 'high') console.warn('[security]', ev.severity, ev.type, ev.zone || '', ev.detail || '');
    return true;
  }

  /** Cheap check after a request; logs at most one memory_anomaly per cooldown. */
  async checkMemory(ctx: { zone?: SecurityZone; path?: string }, snap = memorySnapshot(), t = MEMORY_THRESHOLDS): Promise<boolean> {
    if (!snap || !isMemoryAnomalous(snap, t)) return false;
    const at = this.now();
    if (at - this.lastMemoryEvent < t.cooldownMs) return false;
    this.lastMemoryEvent = at;
    await this.record({ type: 'memory_anomaly', severity: 'high', zone: ctx.zone, path: ctx.path, memory: snap,
      detail: `heapUsed ${Math.round(snap.heapUsed / 1048576)}MB, rss ${Math.round(snap.rss / 1048576)}MB` });
    return true;
  }
}
