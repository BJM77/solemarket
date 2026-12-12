import { describe, it, expect } from 'vitest';
import {
  parseTrackingEvent, sanitizePath, sanitizeHost, isIgnoredPath, isOwnOrigin,
  dayKey, windowStartDay, exitDocId, buildExitReport, MAX_BODY_BYTES,
} from './exit-tracking';

const exit = { type: 'exit', path: '/cards/panini', referrerHost: 'google.com', durationSec: 42, maxScrollPct: 80, sessionId: 'abcd1234-efgh' };

describe('sanitizePath', () => {
  it('strips query, hash and trailing slash, lower-cases', () => {
    expect(sanitizePath('/Cards/Panini/?utm=1#x')).toBe('/cards/panini');
    expect(sanitizePath('/')).toBe('/');
  });
  it('rejects non-paths, protocol-relative and control/markup characters', () => {
    expect(sanitizePath('https://evil.com')).toBeNull();
    expect(sanitizePath('//evil.com')).toBeNull();
    expect(sanitizePath('/a<script>')).toBeNull();
    expect(sanitizePath(42)).toBeNull();
  });
  it('caps length and ignores admin and api pages', () => {
    expect(sanitizePath('/' + 'a'.repeat(500))!.length).toBe(120);
    expect(sanitizePath('/admin/analytics')).toBeNull();
    expect(sanitizePath('/api/x')).toBeNull();
    expect(isIgnoredPath('/administrator-tips')).toBe(false);
  });
});

describe('sanitizeHost', () => {
  it('lower-cases and drops www', () => {
    expect(sanitizeHost('WWW.eBay.com.au')).toBe('ebay.com.au');
  });
  it('rejects junk', () => {
    expect(sanitizeHost('localhost')).toBe('');
    expect(sanitizeHost('a b.com')).toBe('');
    expect(sanitizeHost('evil.com/path')).toBe('');
    expect(sanitizeHost(undefined)).toBe('');
  });
});

describe('parseTrackingEvent', () => {
  it('accepts a valid exit and clamps numbers', () => {
    const r = parseTrackingEvent({ ...exit, durationSec: 999999, maxScrollPct: 250.4 });
    expect(r.ok).toBe(true);
    if (r.ok && r.event.type === 'exit') {
      expect(r.event.durationSec).toBe(21600);
      expect(r.event.maxScrollPct).toBe(100);
    }
  });
  it('accepts an empty referrer host', () => {
    expect(parseTrackingEvent({ ...exit, referrerHost: '' }).ok).toBe(true);
  });
  it('rejects unknown fields, bad session ids, bad numbers and admin paths', () => {
    expect(parseTrackingEvent({ ...exit, email: 'a@b.c' }).ok).toBe(false);
    expect(parseTrackingEvent({ ...exit, sessionId: 'x' }).ok).toBe(false);
    expect(parseTrackingEvent({ ...exit, durationSec: 'a' }).ok).toBe(false);
    expect(parseTrackingEvent({ ...exit, path: '/admin/security' }).ok).toBe(false);
    expect(parseTrackingEvent({ ...exit, referrerHost: 'bad host' }).ok).toBe(false);
  });
  it('accepts a valid outbound click and sanitises the target path', () => {
    const r = parseTrackingEvent({ type: 'outbound', path: '/cards/x/?a=1', targetHost: 'WWW.facebook.com', targetPath: '/marketplace/create?x=1' });
    expect(r).toEqual({ ok: true, event: { type: 'outbound', path: '/cards/x', targetHost: 'facebook.com', targetPath: '/marketplace/create' } });
  });
  it('rejects outbound without a valid host, other types and non-objects', () => {
    expect(parseTrackingEvent({ type: 'outbound', path: '/x', targetHost: 'nope', targetPath: '/' }).ok).toBe(false);
    expect(parseTrackingEvent({ type: 'other' }).ok).toBe(false);
    expect(parseTrackingEvent(null).ok).toBe(false);
    expect(parseTrackingEvent([exit]).ok).toBe(false);
  });
  it('a valid payload fits well inside the 1 KB cap', () => {
    expect(JSON.stringify(exit).length).toBeLessThan(MAX_BODY_BYTES / 2);
  });
});

describe('isOwnOrigin', () => {
  it('allows benched.au only (localhost only outside production)', () => {
    expect(isOwnOrigin('https://benched.au', true)).toBe(true);
    expect(isOwnOrigin('https://www.benched.au', true)).toBe(true);
    expect(isOwnOrigin('https://benched.au.evil.com', true)).toBe(false);
    expect(isOwnOrigin('http://benched.au', true)).toBe(false);
    expect(isOwnOrigin('http://localhost:3000', true)).toBe(false);
    expect(isOwnOrigin('http://localhost:3000', false)).toBe(true);
    expect(isOwnOrigin(null, false)).toBe(false);
  });
});

describe('daily keys', () => {
  it('uses the Perth (UTC+8) calendar day', () => {
    expect(dayKey(Date.UTC(2026, 11, 12, 15, 59))).toBe('2026-12-12');
    expect(dayKey(Date.UTC(2026, 11, 12, 16, 0))).toBe('2026-12-13');
  });
  it('windows include today', () => {
    const now = Date.UTC(2026, 11, 12, 4, 0);
    expect(windowStartDay(now, 7)).toBe('2026-12-06');
    expect(windowStartDay(now, 1)).toBe('2026-12-12');
    expect(windowStartDay(now, 30)).toBe('2026-11-13');
  });
  it('doc ids combine day and hash', () => {
    expect(exitDocId('2026-12-12', 'abc')).toBe('2026-12-12__abc');
  });
});

describe('buildExitReport', () => {
  it('sums per page across days with correct averages and ordering', () => {
    const r = buildExitReport(7, [
      { day: '2026-12-11', path: '/a', exits: 2, totalDurationSec: 60, totalScrollPct: 100 },
      { day: '2026-12-12', path: '/a', exits: 2, totalDurationSec: 20, totalScrollPct: 60 },
      { day: '2026-12-12', path: '/b', exits: 5, totalDurationSec: 50, totalScrollPct: 50 },
      { day: '2026-12-12', path: '/c', exits: 0, totalDurationSec: 0, totalScrollPct: 0 },
    ], []);
    expect(r.totalExits).toBe(9);
    expect(r.exitPages.map((x) => x.path)).toEqual(['/b', '/a']);
    expect(r.exitPages[1]).toEqual({ path: '/a', exits: 4, avgTimeSec: 20, avgScrollPct: 40 });
  });
  it('groups outbound clicks by host with the top source page', () => {
    const r = buildExitReport(30, [], [
      { day: 'd1', host: 'ebay.com.au', targetPath: '/sch/a', sourcePath: '/cards/x', clicks: 3 },
      { day: 'd1', host: 'ebay.com.au', targetPath: '/sch/b', sourcePath: '/cards/y', clicks: 1 },
      { day: 'd2', host: 'ebay.com.au', targetPath: '/sch/a', sourcePath: '/cards/y', clicks: 4 },
      { day: 'd2', host: 'facebook.com', targetPath: '/', sourcePath: '/', clicks: 2 },
    ]);
    expect(r.totalOutbound).toBe(10);
    expect(r.outbound[0]).toEqual({ host: 'ebay.com.au', samplePath: '/sch/a', clicks: 8, topSourcePath: '/cards/y' });
    expect(r.outbound[1].host).toBe('facebook.com');
  });
  it('is empty-safe and ignores junk numbers', () => {
    const r = buildExitReport(7, [{ day: 'd', path: '/z', exits: NaN as unknown as number, totalDurationSec: 1, totalScrollPct: 1 }], []);
    expect(r.totalExits).toBe(0);
    expect(r.exitPages).toEqual([]);
  });
});
