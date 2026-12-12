import { NextRequest, NextResponse } from 'next/server';
import { authAdmin } from '@/lib/firebase/admin';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { isEnvSuperAdmin } from '@/lib/security/roles';
import { validatePrivateContact } from '@/lib/security/private-contacts';
import { readPrivateContact, writePrivateContact } from '@/lib/security/private-contacts-server';
import { afterRoute, guardRoute, reportDenied, security, requestIp } from '@/lib/security/server';
import { hashIp } from '@/lib/security/intrusion-detector';

/**
 * Private contact vault API (private_contacts/{uid}).
 * - Verified Firebase ID token required.
 * - GET: your own record; a super admin may read ONE other record with ?uid=&reason= (audited).
 * - PUT/PATCH: update your own record only. 4 KB payload cap.
 * - No listing / bulk endpoint exists. Every call passes the private_contacts transfer guard
 *   (per-IP, per-user and site-wide low-volume limits + lockdown circuit breaker).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const ZONE = 'private_contacts' as const;
const NO_STORE = { 'Cache-Control': 'no-store, private' };

async function identify(req: NextRequest) {
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ')) return null;
  try {
    const d = await authAdmin.verifyIdToken(h.slice(7), true);
    const superAdmin = isEnvSuperAdmin(d.uid, d.email, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS, d.email_verified) || d.role === 'superadmin';
    return { uid: d.uid, superAdmin };
  } catch {
    return null;
  }
}

function json(body: unknown, status = 200) {
  const text = JSON.stringify(body);
  return { res: new NextResponse(text, { status, headers: { 'Content-Type': 'application/json', ...NO_STORE } }), bytes: text.length };
}

export async function GET(req: NextRequest) {
  const who = await identify(req);
  if (!who) {
    await reportDenied(req, ZONE, 'No valid ID token');
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  const blocked = await guardRoute(req, ZONE, who.uid);
  if (blocked) return blocked;

  const target = req.nextUrl.searchParams.get('uid') || who.uid;
  if (target !== who.uid) {
    if (!who.superAdmin) {
      await reportDenied(req, ZONE, 'Tried to read another user\'s contact record', who.uid, 'role_escalation_attempt');
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
    }
    const reason = (req.nextUrl.searchParams.get('reason') || '').trim();
    if (reason.length < 5 || target.includes('/') || target.length > 128) {
      return NextResponse.json({ error: 'A reason (5+ characters) is required to view another user\'s contact details.' }, { status: 400, headers: NO_STORE });
    }
    await security().detector.record({ type: 'private_contact_read', severity: 'high', zone: ZONE, uid: who.uid, ipHash: hashIp(requestIp(req)),
      path: '/api/security/private-contact', detail: `Super admin viewed ${target}: ${reason.slice(0, 200)}` });
  }
  const contact = await readPrivateContact(target);
  const { res, bytes } = json({ uid: target, contact });
  await afterRoute(req, ZONE, bytes, who.uid);
  return res;
}

async function update(req: NextRequest) {
  const who = await identify(req);
  if (!who) {
    await reportDenied(req, ZONE, 'No valid ID token');
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  const blocked = await guardRoute(req, ZONE, who.uid);
  if (blocked) return blocked;
  const raw = await req.text();
  if (raw.length > 4096) {
    await reportDenied(req, ZONE, 'Oversized contact payload', who.uid);
    return NextResponse.json({ error: 'Payload too large' }, { status: 413, headers: NO_STORE });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE }); }
  if (body && typeof body === 'object' && 'uid' in (body as object) && (body as { uid?: unknown }).uid !== who.uid) {
    await reportDenied(req, ZONE, 'Tried to write another user\'s contact record', who.uid, 'role_escalation_attempt');
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (body && typeof body === 'object') delete (body as { uid?: unknown }).uid;
  const v = validatePrivateContact(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400, headers: NO_STORE });
  await writePrivateContact(who.uid, v.value);
  await security().detector.record({ type: 'private_contact_write', severity: 'low', zone: ZONE, uid: who.uid, ipHash: hashIp(requestIp(req)), bytes: raw.length });
  await afterRoute(req, ZONE, raw.length, who.uid);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export const PUT = update;
export const PATCH = update;
