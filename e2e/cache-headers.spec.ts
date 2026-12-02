import { test, expect } from '@playwright/test';

// Public pages skip middleware so Firebase App Hosting's CDN can cache them (src/config/edge-routing.js).
test('public pages are CDN-cacheable and keep the security headers', async ({ request }) => {
  for (const p of ['/', '/help', '/contact']) {
    const res = await request.get(p);
    expect(res.headers()['cache-control'], p).toBe('public, s-maxage=300, stale-while-revalidate=600');
    expect(res.headers()['content-security-policy'], p).toContain("frame-ancestors 'none'");
    expect(res.headers()['x-frame-options'], p).toBe('DENY');
  }
});

test('checkout and sign-in are never stored', async ({ request }) => {
  for (const p of ['/checkout', '/sign-in']) {
    const res = await request.get(p);
    expect(res.headers()['cache-control'], p).toContain('no-store');
  }
});
