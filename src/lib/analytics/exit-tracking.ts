/**
 * First-party exit-page and outbound-click tracking: pure helpers (no server or browser APIs),
 * shared by the browser tracker, the collection route and the admin report.
 *
 * Privacy: no cookies, no IP, no user id, no query strings. Only a page path, a coarse timing
 * and scroll number, and the host of an external link are ever stored, as daily counters.
 */

export const MAX_BODY_BYTES = 1024;
export const MAX_PATH_LEN = 120;
export const MAX_HOST_LEN = 100;
const MAX_DURATION_SEC = 6 * 60 * 60; // clamp absurd values (a tab left open overnight)

export interface ExitEvent {
  type: 'exit';
  path: string;
  referrerHost: string;
  durationSec: number;
  maxScrollPct: number;
  sessionId: string;
}
export interface OutboundEvent {
  type: 'outbound';
  path: string;
  targetHost: string;
  targetPath: string;
}
export type TrackingEvent = ExitEvent | OutboundEvent;

export type ParseResult = { ok: true; event: TrackingEvent } | { ok: false; reason: string };

const HOST_RE = /^(?=.{1,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;
const EXIT_KEYS = ['type', 'path', 'referrerHost', 'durationSec', 'maxScrollPct', 'sessionId'];
const OUTBOUND_KEYS = ['type', 'path', 'targetHost', 'targetPath'];

/** Normalise a page path: leading slash, no query/hash, no trailing slash, capped length. Null if unusable. */
export function sanitizePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let p = raw.trim();
  if (!p.startsWith('/') || p.startsWith('//')) return null;
  p = p.split('#')[0].split('?')[0];
  if (/[\u0000-\u001f\u007f<>"'`\\]/.test(p)) return null;
  if (p.length > 1) p = p.replace(/\/+$/, '') || '/';
  p = p.toLowerCase();
  if (p.length > MAX_PATH_LEN) p = p.slice(0, MAX_PATH_LEN);
  if (isIgnoredPath(p)) return null;
  return p;
}

/** Admin and API pages are never tracked, so admin browsing doesn't pollute visitor stats. */
export function isIgnoredPath(path: string): boolean {
  return /^\/(admin|api)(\/|$)/.test(path);
}

/** Lower-case hostname, no port / scheme / path. Empty string if invalid. */
export function sanitizeHost(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const h = raw.trim().toLowerCase().replace(/^www\./, '');
  return HOST_RE.test(h) ? h : '';
}

function clampInt(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(max, Math.max(min, Math.round(v)));
}

/** Strictly validate a beacon payload. Unknown fields are rejected, not silently kept. */
export function parseTrackingEvent(input: unknown): ParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'not an object' };
  const o = input as Record<string, unknown>;
  const keys = Object.keys(o);

  if (o.type === 'exit') {
    if (keys.some((k) => !EXIT_KEYS.includes(k))) return { ok: false, reason: 'unknown field' };
    const path = sanitizePath(o.path);
    if (!path) return { ok: false, reason: 'bad path' };
    const durationSec = clampInt(o.durationSec, 0, MAX_DURATION_SEC);
    const maxScrollPct = clampInt(o.maxScrollPct, 0, 100);
    if (durationSec === null || maxScrollPct === null) return { ok: false, reason: 'bad numbers' };
    if (typeof o.sessionId !== 'string' || !SESSION_RE.test(o.sessionId)) return { ok: false, reason: 'bad session' };
    const referrerHost = o.referrerHost === '' || o.referrerHost === undefined ? '' : sanitizeHost(o.referrerHost);
    if (o.referrerHost && !referrerHost) return { ok: false, reason: 'bad referrer' };
    return { ok: true, event: { type: 'exit', path, referrerHost, durationSec, maxScrollPct, sessionId: o.sessionId } };
  }

  if (o.type === 'outbound') {
    if (keys.some((k) => !OUTBOUND_KEYS.includes(k))) return { ok: false, reason: 'unknown field' };
    const path = sanitizePath(o.path);
    if (!path) return { ok: false, reason: 'bad path' };
    const targetHost = sanitizeHost(o.targetHost);
    if (!targetHost) return { ok: false, reason: 'bad target host' };
    // The target path is only a sample for the report; it may be empty or "/".
    const tp = typeof o.targetPath === 'string' ? o.targetPath : '/';
    const targetPath = sanitizePath(tp) ?? '/';
    return { ok: true, event: { type: 'outbound', path, targetHost, targetPath } };
  }

  return { ok: false, reason: 'unknown type' };
}

/** Is this origin one of ours? (Beacons are same-origin; anything else is refused.) */
export function isOwnOrigin(origin: string | null, isProd: boolean): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.protocol === 'https:' && (u.hostname === 'benched.au' || u.hostname.endsWith('.benched.au'))) return true;
    if (!isProd && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  } catch { return false; }
}

// ---------- Daily aggregate keys (Australia/Perth day, fixed UTC+8, no DST) ----------

const PERTH_OFFSET_MS = 8 * 3600_000;

export function dayKey(ms: number): string {
  return new Date(ms + PERTH_OFFSET_MS).toISOString().slice(0, 10);
}

/** First day (inclusive) of a "last N days" window ending today. */
export function windowStartDay(nowMs: number, days: number): string {
  return dayKey(nowMs - (Math.max(1, days) - 1) * 86_400_000);
}

export function exitDocId(day: string, pathHash: string): string { return `${day}__${pathHash}`; }
export function outboundDocId(day: string, pairHash: string): string { return `${day}__${pairHash}`; }

// ---------- Admin report ----------

export interface ExitDailyDoc { day: string; path: string; exits: number; totalDurationSec: number; totalScrollPct: number }
export interface OutboundDailyDoc { day: string; host: string; targetPath: string; sourcePath: string; clicks: number }

export interface ExitRow { path: string; exits: number; avgTimeSec: number; avgScrollPct: number }
export interface OutboundRow { host: string; samplePath: string; clicks: number; topSourcePath: string }
export interface ExitReport {
  days: number;
  totalExits: number;
  totalOutbound: number;
  exitPages: ExitRow[];
  outbound: OutboundRow[];
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function buildExitReport(days: number, exitDocs: ExitDailyDoc[], outboundDocs: OutboundDailyDoc[], topN = 15): ExitReport {
  const byPath = new Map<string, { exits: number; dur: number; scroll: number }>();
  let totalExits = 0;
  for (const d of exitDocs) {
    const exits = num(d.exits);
    if (!d.path || !exits) continue;
    const cur = byPath.get(d.path) || { exits: 0, dur: 0, scroll: 0 };
    cur.exits += exits; cur.dur += num(d.totalDurationSec); cur.scroll += num(d.totalScrollPct);
    byPath.set(d.path, cur);
    totalExits += exits;
  }
  const exitPages: ExitRow[] = [...byPath.entries()]
    .map(([path, v]) => ({ path, exits: v.exits, avgTimeSec: Math.round(v.dur / v.exits), avgScrollPct: Math.round(v.scroll / v.exits) }))
    .sort((a, b) => b.exits - a.exits || a.path.localeCompare(b.path))
    .slice(0, topN);

  const byHost = new Map<string, { clicks: number; sample: string; sampleClicks: number; sources: Map<string, number> }>();
  let totalOutbound = 0;
  for (const d of outboundDocs) {
    const clicks = num(d.clicks);
    if (!d.host || !clicks) continue;
    const cur = byHost.get(d.host) || { clicks: 0, sample: d.targetPath || '/', sampleClicks: 0, sources: new Map() };
    cur.clicks += clicks;
    if (clicks > cur.sampleClicks) { cur.sample = d.targetPath || '/'; cur.sampleClicks = clicks; }
    cur.sources.set(d.sourcePath, (cur.sources.get(d.sourcePath) || 0) + clicks);
    byHost.set(d.host, cur);
    totalOutbound += clicks;
  }
  const outbound: OutboundRow[] = [...byHost.entries()]
    .map(([host, v]) => ({
      host, samplePath: v.sample, clicks: v.clicks,
      topSourcePath: [...v.sources.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
    }))
    .sort((a, b) => b.clicks - a.clicks || a.host.localeCompare(b.host))
    .slice(0, topN);

  return { days, totalExits, totalOutbound, exitPages, outbound };
}
