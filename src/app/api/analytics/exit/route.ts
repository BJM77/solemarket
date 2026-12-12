import { NextRequest, NextResponse } from 'next/server';
import { memoryRateLimit } from '@/lib/rate-limit-guard';
import { requestIp } from '@/lib/security/server';
import { MAX_BODY_BYTES, isOwnOrigin, parseTrackingEvent } from '@/lib/analytics/exit-tracking';
import { recordTrackingEvent } from '@/lib/analytics/exit-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IP_LIMIT = { limit: 40, windowMs: 60_000 };
const SESSION_LIMIT = { limit: 60, windowMs: 60 * 60_000 };
const SITE_LIMIT = { limit: 900, windowMs: 60_000 };
/** Firestore free tier is 20k writes/day; stop recording well before that on this instance. */
const DAILY_WRITE_BUDGET = 8000;
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|node-fetch/i;

const budget = { day: '', used: 0 };
function takeDailyBudget(now = Date.now()): boolean {
  const day = new Date(now).toISOString().slice(0, 10);
  if (budget.day !== day) { budget.day = day; budget.used = 0; }
  if (budget.used >= DAILY_WRITE_BUDGET) return false;
  budget.used += 1;
  return true;
}

const NO_STORE = { 'Cache-Control': 'no-store' };
const ok = () => new NextResponse(null, { status: 204, headers: NO_STORE });

/**
 * Anonymous exit-page / outbound-click beacon. Same-origin only, 1 KB cap, strict validation,
 * per-IP, per-session and site-wide limits, and a daily write budget so it can never flood
 * Firestore. Always answers quickly with an empty response; nothing is returned to the caller.
 */
export async function POST(req: NextRequest) {
  if (!isOwnOrigin(req.headers.get('origin'), process.env.NODE_ENV === 'production')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Too large' }, { status: 413, headers: NO_STORE });
  }
  if (BOT_RE.test(req.headers.get('user-agent') || '')) return ok(); // don't count or store bots

  const ip = requestIp(req);
  if (!memoryRateLimit('exit-ip:' + ip, IP_LIMIT.limit, IP_LIMIT.windowMs)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: NO_STORE });
  }
  if (!memoryRateLimit('exit-site', SITE_LIMIT.limit, SITE_LIMIT.windowMs)) return ok();

  let raw = '';
  try { raw = await req.text(); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE }); }
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: 'Too large' }, { status: 413, headers: NO_STORE });
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE }); }

  const parsed = parseTrackingEvent(json);
  if (!parsed.ok) return NextResponse.json({ error: 'Invalid payload' }, { status: 400, headers: NO_STORE });
  const ev = parsed.event;
  if (ev.type === 'exit' && !memoryRateLimit('exit-sess:' + ev.sessionId, SESSION_LIMIT.limit, SESSION_LIMIT.windowMs)) return ok();

  if (!takeDailyBudget()) return ok();
  try { await recordTrackingEvent(ev); } catch (e) { console.error('[analytics/exit] write failed', e); }
  return ok();
}
