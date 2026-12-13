// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('server-only', () => ({}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    delete: vi.fn(),
    get: vi.fn(() => undefined),
    set: vi.fn(),
  })),
}));

import { POST } from './route';
import { SESSION_RATE_LIMIT_PER_IP } from './limits';

function makeReq(ip: string) {
  return new NextRequest('http://localhost/api/auth/session', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
  });
}

describe('POST /api/auth/session rate limiting', () => {
  it('allows requests under SESSION_RATE_LIMIT_PER_IP and returns 429 with Retry-After once exceeded', async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;

    for (let i = 0; i < SESSION_RATE_LIMIT_PER_IP; i++) {
      const res = await POST(makeReq(ip));
      expect(res.status).toBe(200);
    }

    const blocked = await POST(makeReq(ip));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
  });
});
