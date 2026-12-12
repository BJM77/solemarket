import 'server-only';
import { NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase/admin';
import { CircuitBreaker, type LockdownState, type LockdownStore, type ZoneLockState } from './circuit-breaker';
import { IntrusionDetector, type EventSink, type SecurityEvent } from './intrusion-detector';
import { TransferGuard, type GuardContext } from './transfer-guard';
import type { SecurityZone } from './zones';

/** Firestore-backed lockdown state: system_security/lockdown (Admin SDK only). */
class FirestoreLockdownStore implements LockdownStore {
  private ref() { return firestoreDb.collection('system_security').doc('lockdown'); }
  async read(): Promise<LockdownState> {
    const snap = await this.ref().get();
    return ((snap.exists ? snap.data()?.zones : null) || {}) as LockdownState;
  }
  async write(zone: SecurityZone, state: ZoneLockState): Promise<void> {
    await this.ref().set({ zones: { [zone]: state }, updatedAt: new Date() }, { merge: true });
  }
}

/** Append-only events: security_events/{autoId} (Admin SDK only). */
class FirestoreEventSink implements EventSink {
  async write(e: SecurityEvent): Promise<void> {
    const clean = JSON.parse(JSON.stringify(e));
    await firestoreDb.collection('security_events').add({ ...clean, createdAt: new Date(e.at) });
  }
}

type Singletons = { breaker: CircuitBreaker; detector: IntrusionDetector; guard: TransferGuard };
const g = globalThis as unknown as { __benchedSecurity?: Singletons };

export function security(): Singletons {
  if (!g.__benchedSecurity) {
    const breaker = new CircuitBreaker(new FirestoreLockdownStore(), 5_000);
    const detector = new IntrusionDetector(new FirestoreEventSink());
    g.__benchedSecurity = { breaker, detector, guard: new TransferGuard(breaker, detector) };
  }
  return g.__benchedSecurity;
}

export function requestIp(req: Request): string {
  return (req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown').split(',')[0].trim();
}

/**
 * Route helper: runs the transfer guard. Returns a response to send back when the
 * transfer is refused (429 / 413 / 503 Service Locked Down), or null to continue.
 */
export async function guardRoute(req: Request, zone: SecurityZone, uid?: string | null): Promise<NextResponse | null> {
  const ctx: GuardContext = { zone, ip: requestIp(req), uid, path: safePath(req), requestBytes: Number(req.headers.get('content-length') || 0) || undefined };
  try {
    const res = await security().guard.check(ctx);
    if (res.allowed) return null;
    return NextResponse.json({ error: res.reason }, { status: res.status, headers: res.status === 503 ? { 'Retry-After': '300' } : undefined });
  } catch (e) {
    console.error('[security] guard error', e);
    return null; // never take the site down because the guard itself failed
  }
}

/** After a guarded response: count bytes and run the cheap memory check. */
export async function afterRoute(req: Request, zone: SecurityZone, bytes: number, uid?: string | null): Promise<void> {
  try {
    const ctx: GuardContext = { zone, ip: requestIp(req), uid, path: safePath(req) };
    await security().guard.recordBytes(ctx, bytes);
    await security().detector.checkMemory({ zone, path: ctx.path });
  } catch { /* best effort */ }
}

/** Log a denied / unauthorised attempt for a zone (counts toward its burst lockdown). */
export async function reportDenied(req: Request, zone: SecurityZone, why: string, uid?: string | null,
  type: 'denied_access' | 'role_escalation_attempt' | 'invalid_token' = 'denied_access'): Promise<void> {
  try {
    await security().guard.recordDenied({ zone, ip: requestIp(req), uid, path: safePath(req) }, why, true, type);
  } catch { /* best effort */ }
}

/** Server-action variant (no Request object): guard by IP string. */
export async function guardAction(zone: SecurityZone, ip: string, uid?: string | null, path = 'server-action'): Promise<{ ok: true } | { ok: false; status: number; reason: string }> {
  try {
    const res = await security().guard.check({ zone, ip, uid, path });
    return res.allowed ? { ok: true } : { ok: false, status: res.status, reason: res.reason };
  } catch {
    return { ok: true };
  }
}

function safePath(req: Request): string {
  try { return new URL(req.url).pathname; } catch { return ''; }
}
