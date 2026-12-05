import { test, expect } from '@playwright/test';

// Public pages skip middleware so Firebase App Hosting's CDN can cache them (src/config/edge-routing.js).
test('public pages are CDN-cacheable and keep the security headers', async ({ request }) => {
  test.setTimeout(180_000);
  // Section indexes can be slow in CI (no Firestore credentials); check headers only, one at a time.
  for (const p of ['/', '/help', '/contact', '/browse', '/shoes', '/cards', '/coins', '/pokemon', '/multibuy', '/wtb']) {
    const res = await request.get(p, { timeout: 60_000 });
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

// Player and set pages (src/lib/seo/card-entities.ts) are public and skip middleware like the other cacheable pages.
test('player and set directories are CDN-cacheable', async ({ request }) => {
  for (const p of ['/players', '/sets']) {
    const res = await request.get(p);
    expect(res.status(), p).toBe(200);
    expect(res.headers()['cache-control'], p).toBe('public, s-maxage=300, stale-while-revalidate=600');
    expect(res.headers()['x-frame-options'], p).toBe('DENY');
  }
});

test('an unknown player or set page is a 404, not a thin page', async ({ request }) => {
  test.setTimeout(90_000);
  for (const p of ['/players/nobody-by-this-name', '/sets/1850-no-such-set-basketball', '/players/Bad_Slug']) {
    expect((await request.get(p, { timeout: 30_000 })).status(), p).toBe(404);
  }
});
