import { SlidingWindow } from './sliding-window';
import { CircuitBreaker } from './circuit-breaker';
import { IntrusionDetector, hashIp } from './intrusion-detector';
import { ZONE_POLICIES, type SecurityZone, type ZonePolicy } from './zones';

export interface GuardContext {
  zone: SecurityZone;
  ip: string;
  uid?: string | null;
  path?: string;
  /** Request body size, if known. */
  requestBytes?: number;
}

export type GuardResult =
  | { allowed: true }
  | { allowed: false; status: 413 | 429 | 503; reason: string };

/**
 * Transfer guard: the single choke point for sensitive data movement.
 * Order: lockdown check -> payload cap -> per-IP / per-user limits -> site-wide volume
 * (auto-trips the zone's lockdown when exceeded). Responses are reported afterwards with
 * recordBytes() so byte volume is tracked too, and denials with recordDenied().
 */
export class TransferGuard {
  readonly windows = new SlidingWindow();

  constructor(
    readonly breaker: CircuitBreaker,
    readonly detector: IntrusionDetector,
    readonly policies: Record<SecurityZone, ZonePolicy> = ZONE_POLICIES,
    private now: () => number = Date.now,
  ) {}

  async check(ctx: GuardContext): Promise<GuardResult> {
    const p = this.policies[ctx.zone];
    const ipHash = hashIp(ctx.ip);
    const t = this.now();
    const base = { zone: ctx.zone, path: ctx.path, ipHash, uid: ctx.uid ?? null };

    if (await this.breaker.isLocked(ctx.zone)) {
      await this.detector.record({ ...base, type: 'lockdown_blocked', severity: 'medium', detail: 'Transfer refused: zone locked down' });
      return { allowed: false, status: 503, reason: 'Service Locked Down' };
    }
    if ((ctx.requestBytes || 0) > p.maxPayloadBytes) {
      await this.detector.record({ ...base, type: 'oversized_payload', severity: 'medium', bytes: ctx.requestBytes, detail: `Payload over ${p.maxPayloadBytes} bytes` });
      await this.recordDenied(ctx, 'oversized payload', false);
      return { allowed: false, status: 413, reason: 'Payload too large' };
    }
    if (!this.windows.tryTake(`${ctx.zone}:ip:${ipHash}`, p.perIp.limit, p.perIp.windowMs, t)) {
      await this.detector.record({ ...base, type: 'rate_limited', severity: 'medium', detail: 'Per-IP limit' });
      await this.recordDenied(ctx, 'per-IP limit', false);
      return { allowed: false, status: 429, reason: 'Too many requests' };
    }
    if (ctx.uid && !this.windows.tryTake(`${ctx.zone}:uid:${ctx.uid}`, p.perUser.limit, p.perUser.windowMs, t)) {
      await this.detector.record({ ...base, type: 'rate_limited', severity: 'medium', detail: 'Per-user limit' });
      await this.recordDenied(ctx, 'per-user limit', false);
      return { allowed: false, status: 429, reason: 'Too many requests' };
    }
    const total = this.windows.add(`${ctx.zone}:global`, p.global.windowMs, 1, t);
    if (total > p.global.limit) {
      if (p.autoLock) {
        await this.trip(ctx, `Site-wide request volume ${total} over ${p.global.limit} in ${Math.round(p.global.windowMs / 60000)} min`);
        return { allowed: false, status: 503, reason: 'Service Locked Down' };
      }
      await this.detector.record({ ...base, type: 'transfer_volume_exceeded', severity: 'high', detail: `Site-wide volume ${total}` });
      return { allowed: false, status: 429, reason: 'Too many requests' };
    }
    if (ctx.requestBytes) await this.recordBytes(ctx, ctx.requestBytes);
    return { allowed: true };
  }

  /** Count bytes moved; trips the zone if the byte budget is exceeded. */
  async recordBytes(ctx: GuardContext, bytes: number): Promise<void> {
    const p = this.policies[ctx.zone];
    const total = this.windows.add(`${ctx.zone}:bytes`, p.bytes.windowMs, Math.max(0, bytes), this.now());
    if (total > p.bytes.limit) {
      if (p.autoLock) await this.trip(ctx, `Data volume ${total} bytes over ${p.bytes.limit} in ${Math.round(p.bytes.windowMs / 60000)} min`);
      else await this.detector.record({ zone: ctx.zone, path: ctx.path, ipHash: hashIp(ctx.ip), type: 'transfer_volume_exceeded', severity: 'high', bytes: total });
    }
  }

  /** Record an unauthorised/denied attempt. A burst trips the zone. */
  async recordDenied(ctx: GuardContext, why: string, log = true, type: 'denied_access' | 'role_escalation_attempt' | 'invalid_token' = 'denied_access'): Promise<void> {
    const p = this.policies[ctx.zone];
    if (log) {
      await this.detector.record({ zone: ctx.zone, path: ctx.path, ipHash: hashIp(ctx.ip), uid: ctx.uid ?? null, type,
        severity: type === 'role_escalation_attempt' ? 'high' : 'medium', detail: why });
    }
    const n = this.windows.add(`${ctx.zone}:denied`, p.deniedBurst.windowMs, 1, this.now());
    if (n > p.deniedBurst.limit && p.autoLock) await this.trip(ctx, `${n} denied attempts in ${Math.round(p.deniedBurst.windowMs / 60000)} min`);
  }

  private async trip(ctx: GuardContext, reason: string) {
    if (await this.breaker.isLocked(ctx.zone)) return;
    try { await this.breaker.lock(ctx.zone, reason, 'auto', true); } catch (e) { console.error('[security] lock persist failed', e); }
    await this.detector.record({ zone: ctx.zone, path: ctx.path, ipHash: hashIp(ctx.ip), uid: ctx.uid ?? null,
      type: 'lockdown_tripped', severity: 'critical', detail: reason, memory: undefined });
  }
}
