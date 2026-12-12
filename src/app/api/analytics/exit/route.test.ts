import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({ authAdmin: {}, firestoreDb: {} }));
vi.mock('@/lib/security/server', () => ({ requestIp: (r: Request) => r.headers.get('x-forwarded-for') || 'unknown' }));
const { recordTrackingEvent } = vi.hoisted(() => ({ recordTrackingEvent: vi.fn(async () => {}) }));
vi.mock('@/lib/analytics/exit-store', () => ({ recordTrackingEvent }));

import { NextRequest } from 'next/server';
import { POST } from './route';

const good = { type: 'exit', path: '/cards', referrerHost: '', durationSec: 5, maxScrollPct: 20, sessionId: 'sess-abcdefgh' };
let n = 0;
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest('https://benched.au/api/analytics/exit', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { origin: 'https://benched.au', 'x-forwarded-for': '10.0.0.' + (++n), 'user-agent': 'Mozilla/5.0 Mobile', ...headers },
  });

beforeEach(() => { recordTrackingEvent.mockClear(); });

describe('POST /api/analytics/exit', () => {
  it('stores a valid same-origin beacon', async () => {
    const res = await POST(post(good));
    expect(res.status).toBe(204);
    expect(recordTrackingEvent).toHaveBeenCalledTimes(1);
  });
  it('refuses other origins and a missing origin', async () => {
    expect((await POST(post(good, { origin: 'https://evil.com' }))).status).toBe(403);
    const noOrigin = new NextRequest('https://benched.au/api/analytics/exit', { method: 'POST', body: JSON.stringify(good) });
    expect((await POST(noOrigin)).status).toBe(403);
    expect(recordTrackingEvent).not.toHaveBeenCalled();
  });
  it('refuses oversized bodies', async () => {
    const res = await POST(post({ ...good, path: '/' + 'a'.repeat(2000) }));
    expect(res.status).toBe(413);
    expect(recordTrackingEvent).not.toHaveBeenCalled();
  });
  it('rejects invalid JSON and invalid payloads without writing', async () => {
    expect((await POST(post('{nope'))).status).toBe(400);
    expect((await POST(post({ ...good, extra: 1 }))).status).toBe(400);
    expect((await POST(post({ ...good, path: '/admin/x' }))).status).toBe(400);
    expect(recordTrackingEvent).not.toHaveBeenCalled();
  });
  it('does not store bots', async () => {
    const res = await POST(post(good, { 'user-agent': 'Googlebot/2.1' }));
    expect(res.status).toBe(204);
    expect(recordTrackingEvent).not.toHaveBeenCalled();
  });
  it('rate limits a single IP', async () => {
    const h = { 'x-forwarded-for': '203.0.113.9' };
    let last = 0;
    for (let i = 0; i < 45; i++) last = (await POST(post({ ...good, sessionId: 'sess-' + 'ab'.repeat(4) + i }, h))).status;
    expect(last).toBe(429);
    expect(recordTrackingEvent.mock.calls.length).toBeLessThanOrEqual(40);
  });
});
