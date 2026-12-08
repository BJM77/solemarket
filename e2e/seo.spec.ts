import { test, expect } from '@playwright/test';

test('sitemap index is served at /sitemap.xml', async ({ request }) => {
  const res = await request.get('/sitemap.xml');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('xml');
  expect(await res.text()).toContain('<sitemapindex');
});

for (const [path, title] of [['/shoes', /Sneakers/], ['/help', /Help Centre/], ['/terms', /Terms of Service/], ['/contact', /Contact Us/]] as const) {
  test(`${path} has its own title without a doubled brand`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const t = await page.title();
    expect(t).toMatch(title);
    expect(t).not.toMatch(/Benched.*\|.*Benched/);
    expect(t).not.toMatch(/Sneakers Sneakers/);
  });
}

test('auth pages and 404 are noindex', async ({ page }) => {
  for (const p of ['/sign-in', '/sign-up', '/this-page-does-not-exist']) {
    await page.goto(p, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('meta[name="robots"]').last()).toHaveAttribute('content', /noindex/);
  }
});

test('search action points at a real route and no placeholder phone', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  const all = ld.join('\n');
  expect(all).toContain('/browse?q={search_term_string}');
  expect(all).not.toContain('+61400000000');
  expect(all).not.toMatch(/benched\.auhttps/);
});

test('/sell/guide redirects to the public seller page', async ({ page }) => {
  await page.goto('/sell/guide');
  await expect(page).toHaveURL(/\/sell\/?$/);
});

test('robots.txt disallows query parameters and allows Google Merchant feed', async ({ request }) => {
  const res = await request.get('/robots.txt');
  expect(res.status()).toBe(200);
  const text = await res.text();
  // Only crawl-wasting query params are blocked (not every query string).
  expect(text).toContain('Disallow: /*?q=*');
  expect(text).toContain('Disallow: /*?sort=*');
  expect(text).toContain('Allow: /api/feeds/google-merchant');
  expect(text).toContain('Allow: /feeds/google-merchant.xml');
  expect(text).toMatch(/^Sitemap: /m);
});

for (const feedPath of ['/feeds/google-merchant.xml', '/api/feeds/google-merchant']) {
  test(`Google Merchant Center feed ${feedPath} returns valid XML`, async ({ request }) => {
    const res = await request.get(feedPath);
    // CI has no Firestore credentials: the feed then answers 503 (never cached) instead of an
    // empty feed that would make Merchant Center drop every product.
    if (res.status() === 503) {
      expect(res.headers()['cache-control']).toContain('no-store');
      return;
    }
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('xml');
    expect(res.headers()['cache-control']).toContain('public');
    const text = await res.text();
    expect(text).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
    expect(text).toContain('<title>Benched Australia Marketplace Feed</title>');
  });
}

test('/log and /cart redirect to real pages', async ({ request }) => {
  const log = await request.get('/log', { maxRedirects: 0 });
  expect(log.status()).toBe(308);
  expect(log.headers()['location']).toMatch(/\/sign-in$/);
  const cart = await request.get('/cart', { maxRedirects: 0 });
  expect([307, 308]).toContain(cart.status());
  expect(cart.headers()['location']).toMatch(/\/checkout$/);
});

test('/pokmon permanently redirects to /pokemon', async ({ request }) => {
  const res = await request.get('/pokmon', { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers()['location']).toMatch(/\/pokemon\/?$/);
});

for (const path of ['/contact', '/how-it-works', '/wtb', '/drops', '/card-drops']) {
  test(`${path} has a self canonical`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${path}$`));
  });
}

test('sitemap index lists the coins and Pokémon sitemaps', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('/coins/sitemap.xml');
  expect(xml).toContain('/pokemon/sitemap.xml');
});

test('/perth is an indexable landing page with its own canonical', async ({ page }) => {
  const res = await page.goto('/perth', { waitUntil: 'domcontentloaded' });
  expect(res?.status()).toBe(200);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toContainText(/Perth/i);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/perth$/);
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
});

test('filtered section URLs point at the clean page and are noindex, follow', async ({ page }) => {
  // Two server renders; CI has no reachable Firestore, so each waits on backend timeouts.
  test.setTimeout(90000);
  for (const [path, canonical] of [['/shoes?subCategory=Jordan&brand=Jordan', /\/shoes$/], ['/cards?priceRange=0-50', /\/cards$/]] as const) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
    await expect(page.locator('meta[name="robots"]').last()).toHaveAttribute('content', /noindex, ?follow/);
  }
});

test('a comma-joined duplicate redirect path is repaired with one 308', async ({ request }) => {
  const clean = '/cards/some-card/abc123';
  const res = await request.get(`${clean},${clean}`, { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers()['location']).toMatch(/\/cards\/some-card\/abc123$/);
});
