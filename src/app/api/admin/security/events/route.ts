import { NextRequest, NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireSuperAdminRequest } from '@/lib/security/admin-route';
import { isSecurityZone } from '@/lib/security/zones';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

/** Recent intrusion / anomaly events, newest first (super admin only). ?severity=&zone=&limit= */
export async function GET(req: NextRequest) {
  const admin = await requireSuperAdminRequest(req);
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(1, Number(sp.get('limit')) || 100), 200);
  const severity = sp.get('severity');
  const zone = sp.get('zone');
  // Single-field order only (no composite index needed); filter in memory.
  const snap = await firestoreDb.collection('security_events').orderBy('at', 'desc').limit(500).get();
  type Row = Record<string, unknown> & { severity?: string; zone?: string };
  let events: Row[] = snap.docs.map((d: { id: string; data: () => Record<string, unknown> }) => {
    const { createdAt: _c, ...rest } = d.data();
    return { id: d.id, ...rest } as Row;
  });
  if (severity && SEVERITIES.includes(severity)) events = events.filter((e) => e.severity === severity);
  if (zone && isSecurityZone(zone)) events = events.filter((e) => e.zone === zone);
  return NextResponse.json({ events: events.slice(0, limit) }, { headers: { 'Cache-Control': 'no-store' } });
}
