import { NextRequest, NextResponse } from 'next/server';
import { requireSuperAdminRequest } from '@/lib/security/admin-route';
import { guardRoute, security, requestIp } from '@/lib/security/server';
import { isSecurityZone, ZONE_POLICIES } from '@/lib/security/zones';
import { hashIp, memorySnapshot, MEMORY_THRESHOLDS } from '@/lib/security/intrusion-detector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

/** Zone lock status, thresholds and memory snapshot (super admin only). */
export async function GET(req: NextRequest) {
  const admin = await requireSuperAdminRequest(req);
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  const zones = await security().breaker.summary();
  return NextResponse.json({ zones, policies: ZONE_POLICIES, memory: memorySnapshot(), memoryThresholds: MEMORY_THRESHOLDS }, { headers: NO_STORE });
}

/** Lock or unlock a zone: { zone, action: 'lock' | 'unlock', reason }. Audited. */
export async function POST(req: NextRequest) {
  const admin = await requireSuperAdminRequest(req);
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  // The kill switch itself isn't blocked by an admin_exports lockdown, only rate limited.
  const limited = await guardRoute(req, 'auth_sensitive', admin.uid);
  if (limited && limited.status !== 503) return limited;
  const body = await req.json().catch(() => null) as { zone?: unknown; action?: unknown; reason?: unknown } | null;
  if (!body || !isSecurityZone(body.zone) || (body.action !== 'lock' && body.action !== 'unlock')) {
    return NextResponse.json({ error: 'zone and action (lock|unlock) are required' }, { status: 400, headers: NO_STORE });
  }
  const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 300) : (body.action === 'lock' ? 'Locked by super admin' : 'Unlocked by super admin');
  const { breaker, detector } = security();
  const state = body.action === 'lock' ? await breaker.lock(body.zone, reason, admin.uid, false) : await breaker.unlock(body.zone, admin.uid, reason);
  await detector.record({ type: body.action === 'lock' ? 'manual_lock' : 'manual_unlock', severity: 'critical', zone: body.zone, uid: admin.uid,
    ipHash: hashIp(requestIp(req)), path: '/api/admin/security/lockdown', detail: reason });
  return NextResponse.json({ ok: true, zone: body.zone, state }, { headers: NO_STORE });
}
