import { test, expect, devices } from '@playwright/test';
import { flowsEnabled } from './helpers';

// Guards the "site opens, goes blank, then reloads" blink. On page load the cart
// provider replaced its empty bundles list (and restored saved cart / viewed items),
// which re-rendered every listing card while the homepage rails were still hydrating.
// React then threw the rails' server HTML away and showed their skeletons until it
// could render them again. Also checks the page is never reloaded.
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use(iPhone);

test.describe('homepage first load (seeded emulators)', () => {
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('listing rails stay on screen once painted, and the page never reloads', async ({ page }) => {
    test.setTimeout(90_000);

    // A returning visitor: saved cart and viewed items are restored from localStorage on mount.
    await page.addInitScript(() => {
      try {
        if (!localStorage.getItem('benched-cart')) {
          localStorage.setItem('benched-cart', JSON.stringify([
            { id: 'e2e-saved-cart-item', title: 'Saved cart item', price: 10, quantity: 1, sellerId: 'e2e-saved-seller', imageUrls: [] },
          ]));
        }
        if (!localStorage.getItem('viewedProductIds')) localStorage.setItem('viewedProductIds', JSON.stringify(['seen-1', 'seen-2']));
      } catch { /* storage blocked */ }

      type Probe = { firstPaintAt: number | null; lostAt: number[]; loads: number };
      const w = window as unknown as { __railProbe: Probe };
      w.__railProbe = { firstPaintAt: null, lostAt: [], loads: 0 };
      window.addEventListener('load', () => { w.__railProbe.loads += 1; });
      const railTiles = () => document.querySelectorAll('#main-content [data-testid="product-price"]').length;
      const tick = () => {
        const n = railTiles();
        const p = w.__railProbe;
        if (n > 0 && p.firstPaintAt === null) p.firstPaintAt = Math.round(performance.now());
        else if (n === 0 && p.firstPaintAt !== null) p.lostAt.push(Math.round(performance.now()));
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    let documentRequests = 0;
    page.on('request', (r) => {
      if (r.resourceType() === 'document' && r.frame() === page.mainFrame()) documentRequests += 1;
    });

    await page.goto('/', { waitUntil: 'commit' });
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __railProbe: { firstPaintAt: number | null } }).__railProbe.firstPaintAt), { timeout: 30_000 })
      .not.toBeNull();

    // Long enough for hydration, the idle Firebase SDK load and the auth callback.
    await page.waitForTimeout(6_000);

    const probe = await page.evaluate(() => (window as unknown as { __railProbe: { firstPaintAt: number; lostAt: number[]; loads: number } }).__railProbe);
    expect(probe.lostAt, `listing tiles vanished after first paint at ${probe.firstPaintAt}ms`).toEqual([]);
    expect(probe.loads, 'the window load event fires once (no full reload)').toBeLessThanOrEqual(1);
    expect(documentRequests, 'the page document is requested once (no reload)').toBe(1);
  });
});
