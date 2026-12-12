import { NextRequest, NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { memoryRateLimit } from '@/lib/rate-limit-guard';
import { guardRoute, reportDenied } from '@/lib/security/server';
import {
  QUICK_ACTION_COLLECTION, checkQuickActionRecord, hashQuickActionToken, isQuickAction, isWellFormedToken,
  type QuickAction, type QuickActionTokenRecord,
} from '@/lib/security/quick-action-tokens';

/**
 * Seller quick actions from a one-time link (Telegram / email / buyer proof-of-sale QR).
 * GET only shows a confirmation page and never changes anything (link scanners and
 * prefetchers can't trigger it). The change happens on POST with confirm=yes.
 * Tokens are 32 random bytes; only their SHA-256 hash is stored, server-side, in
 * quick_action_tokens/{hash}, with a 7-day expiry, and each token works once.
 */
export const runtime = 'nodejs';

const LABEL: Record<QuickAction, string> = { pending: 'Mark as PENDING', sold: 'Mark as SOLD', available: 'Relist as AVAILABLE' };

function ipOf(req: NextRequest) {
  return (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function page(title: string, body: string, status = 200) {
  return new NextResponse(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} | Benched.au</title><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"></head>
<body style="font-family:system-ui,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;text-align:center">
<div style="background:#fff;padding:32px;border-radius:24px;max-width:380px;width:100%;box-shadow:0 10px 30px rgba(0,0,0,.08)">
<h1 style="font-size:22px;margin:0 0 12px">${esc(title)}</h1>${body}
<p style="margin-top:24px"><a href="https://benched.au/seller/dashboard" style="color:#ea580c;font-weight:700">Go to Dashboard</a></p></div></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' } },
  );
}

async function loadRecord(token: string) {
  const ref = firestoreDb.collection(QUICK_ACTION_COLLECTION).doc(hashQuickActionToken(token));
  const snap = await ref.get();
  return { ref, rec: snap.exists ? (snap.data() as QuickActionTokenRecord) : null };
}

export async function GET(request: NextRequest) {
  if (!memoryRateLimit('quick-action:get:' + ipOf(request), 30, 60_000)) return page('Too many requests', '<p>Please wait a minute and try again.</p>', 429);
  const blocked = await guardRoute(request, 'auth_sensitive');
  if (blocked) return page(blocked.status === 503 ? 'Temporarily unavailable' : 'Too many requests', '<p>Please try again later.</p>', blocked.status);
  const sp = request.nextUrl.searchParams;
  const token = sp.get('token');
  const action = sp.get('action');
  if (!isWellFormedToken(token) || !isQuickAction(action)) {
    await reportDenied(request, 'auth_sensitive', 'Malformed quick-action link', null, 'invalid_token');
    return page('Link not valid', '<p>This link is invalid or has expired. Open your dashboard to update the listing.</p>', 400);
  }
  const { rec } = await loadRecord(token);
  const check = checkQuickActionRecord(rec, action, null);
  if (!check.ok) await reportDenied(request, 'auth_sensitive', 'Quick-action token ' + check.reason, null, 'invalid_token');
  if (!check.ok) return page('Link not valid', '<p>This link is invalid, already used, or has expired. Open your dashboard to update the listing.</p>', 403);
  return page('Confirm update', `<p style="color:#475569">${esc(LABEL[action])}?</p>
<form method="POST" action="/api/seller/quick-action">
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="action" value="${esc(action)}"><input type="hidden" name="confirm" value="yes">
<button type="submit" style="width:100%;padding:14px;border:0;border-radius:16px;background:#ea580c;color:#fff;font-weight:700;font-size:16px">Confirm</button></form>`);
}

export async function POST(request: NextRequest) {
  if (!memoryRateLimit('quick-action:post:' + ipOf(request), 10, 60_000)) return page('Too many requests', '<p>Please wait a minute and try again.</p>', 429);
  const blocked = await guardRoute(request, 'auth_sensitive');
  if (blocked) return page(blocked.status === 503 ? 'Temporarily unavailable' : 'Too many requests', '<p>Please try again later.</p>', blocked.status);
  let token: unknown, action: unknown, confirm: unknown;
  try {
    const len = Number(request.headers.get('content-length') || 0);
    if (len > 4096) return page('Request too large', '', 413);
    const form = await request.formData();
    token = form.get('token'); action = form.get('action'); confirm = form.get('confirm');
  } catch {
    return page('Link not valid', '<p>Bad request.</p>', 400);
  }
  if (confirm !== 'yes' || !isWellFormedToken(token) || !isQuickAction(action)) {
    return page('Link not valid', '<p>This link is invalid or has expired.</p>', 400);
  }
  try {
    const ref = firestoreDb.collection(QUICK_ACTION_COLLECTION).doc(hashQuickActionToken(token));
    const result = await firestoreDb.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      const rec = snap.exists ? (snap.data() as QuickActionTokenRecord) : null;
      const check = checkQuickActionRecord(rec, action as QuickAction, null);
      if (!check.ok || !rec) return { ok: false as const };
      const productRef = firestoreDb.collection('products').doc(rec.productId);
      const pSnap = await tx.get(productRef);
      if (!pSnap.exists || pSnap.data()?.sellerId !== rec.sellerId) return { ok: false as const };
      const update: Record<string, unknown> = { enquiryStatus: action, updatedAt: FieldValue.serverTimestamp() };
      if (action === 'sold') update.status = 'sold';
      if (action === 'available') {
        update.status = 'available';
        update.enquiryStatus = FieldValue.delete();
        update.heldBy = FieldValue.delete();
        update.holdExpiresAt = FieldValue.delete();
      }
      tx.update(productRef, update);
      tx.update(ref, { usedAtMs: Date.now() });
      return { ok: true as const, productId: rec.productId, heldBy: pSnap.data()?.heldBy as string | undefined };
    });
    if (!result.ok) await reportDenied(request, 'auth_sensitive', 'Rejected quick-action POST', null, 'invalid_token');
    if (!result.ok) return page('Link not valid', '<p>This link is invalid, already used, or has expired. Open your dashboard to update the listing.</p>', 403);

    if (action === 'sold' && result.heldBy) {
      try {
        const { triggerReviewNudge } = await import('@/app/actions/seller/nudge-actions');
        await triggerReviewNudge(result.productId, result.heldBy);
      } catch (e) { console.error('review nudge failed', e); }
    }
    const msg = action === 'sold'
      ? 'The item has been marked as SOLD and removed from the public feed.'
      : action === 'available' ? 'The listing is now back to AVAILABLE for other buyers.' : 'The listing is now marked as PENDING. Other buyers will see it as Under Offer.';
    return page('Success!', `<p style="color:#475569">${esc(msg)}</p>`);
  } catch (error) {
    console.error('Quick action error:', error);
    return page('Something went wrong', '<p>Please try again from your dashboard.</p>', 500);
  }
}
