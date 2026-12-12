import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequest } from '@/lib/security/admin-route';
import { guardRoute, afterRoute } from '@/lib/security/server';
import { loadExitReport } from '@/lib/analytics/exit-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

/** Exit pages and outbound clicks for the last 7 or 30 days (admin / super admin only). ?days=7|30 */
export async function GET(req: NextRequest) {
  const admin = await requireAdminRequest(req);
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  const blocked = await guardRoute(req, 'admin_exports', admin.uid);
  if (blocked) return blocked;
  const days = req.nextUrl.searchParams.get('days') === '30' ? 30 : 7;
  try {
    const report = await loadExitReport(days);
    await afterRoute(req, 'admin_exports', JSON.stringify(report).length, admin.uid);
    return NextResponse.json(report, { headers: NO_STORE });
  } catch (e) {
    console.error('[admin/analytics/exits] failed', e);
    return NextResponse.json({ error: 'Failed to load exit analytics' }, { status: 500, headers: NO_STORE });
  }
}
