import { test, expect } from '@playwright/test';
import { flowsEnabled, seedNavListings } from './helpers';

const idFrom = (url: string) => new URL(url).pathname.split('/').filter(Boolean).pop()!;

// Next steps through every listing matching the browse filters, then the rest, with no repeats.
test.describe('listing Previous/Next sequence', () => {
  test.use({ bypassCSP: true, viewport: { width: 1280, height: 900 } });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('filtered listings first, then the remainder, never twice, then a friendly end', async ({ page }) => {
    test.setTimeout(180_000);
    await seedNavListings();
    // A filtered URL makes the grid fetch live (not the build-time first page).
    await page.goto('/shoes?brand=E2ENav');
    // Inside the browse grid (the header ticker also links listings, and it never stops moving),
    // and only the tile layout shown at this width (phones and desktop render separate tiles).
    const grid = page.locator('[data-listing-ctx]');
    const first = grid.locator('a[href$="/e2e-nav-a"]').filter({ visible: true }).first();
    await expect(first).toBeVisible({ timeout: 45_000 });
    await expect(grid.locator('a[href$="/e2e-nav-c"]').filter({ visible: true }).first()).toBeVisible();
    await first.click();
    await expect(page).toHaveURL(/\/e2e-nav-a$/, { timeout: 45_000 });

    const seen: string[] = ['e2e-nav-a'];
    const next = page.getByTestId('listing-nav-next');
    for (let step = 0; step < 40; step++) {
      // Wait until Next is a link (more listings) or the end button.
      await expect(async () => {
        const isEnd = (await next.getAttribute('data-end')) === 'true';
        const href = await next.getAttribute('href');
        expect(isEnd || !!href).toBe(true);
      }).toPass({ timeout: 30_000 });
      if ((await next.getAttribute('data-end')) === 'true') break;
      const before = page.url();
      await next.click();
      await expect(page).not.toHaveURL(before, { timeout: 30_000 });
      seen.push(idFrom(page.url()));
    }

    expect(seen.slice(0, 3)).toEqual(['e2e-nav-a', 'e2e-nav-b', 'e2e-nav-c']);
    expect(seen).toContain('e2e-nav-other');
    expect(seen.indexOf('e2e-nav-other')).toBeGreaterThan(2);
    expect(new Set(seen).size).toBe(seen.length);
    // Pokémon listings stay out of main-site sequences.
    expect(seen).not.toContain('e2e-live-1');
    expect(seen).not.toContain('e2e-guest-1');

    await next.click();
    const end = page.getByTestId('listing-sequence-end');
    await expect(end).toContainText(/seen every listing/i);
    await expect(end.getByRole('link', { name: /back to browse/i })).toHaveAttribute('href', '/shoes?brand=E2ENav');

    // Previous walks back through what was seen.
    await page.getByTestId('listing-nav-prev').click();
    await expect(page).toHaveURL(new RegExp(`/${seen[seen.length - 2]}$`), { timeout: 30_000 });
  });

  test('opened directly, Previous and Next walk to the adjacent ads', async ({ page }) => {
    test.setTimeout(180_000);
    await seedNavListings();
    // /product/{id} permanently redirects to the canonical /shoes/{slug}/{id} URL.
    await page.goto('/product/e2e-nav-b');
    await expect(page).toHaveURL(/\/e2e-nav-b$/, { timeout: 45_000 });

    const next = page.getByTestId('listing-nav-next');
    const prev = page.getByTestId('listing-nav-prev');
    await expect(async () => {
      expect(await next.getAttribute('href')).toMatch(/e2e-nav-c$/);
      expect(await prev.getAttribute('href')).toMatch(/e2e-nav-a$/);
    }).toPass({ timeout: 30_000 });

    await next.click();
    await expect(page).toHaveURL(/\/e2e-nav-c$/, { timeout: 30_000 });
    await expect(async () => {
      expect(await page.getByTestId('listing-nav-next').getAttribute('href')).toMatch(/e2e-nav-other$/);
      expect(await page.getByTestId('listing-nav-prev').getAttribute('href')).toMatch(/e2e-nav-b$/);
    }).toPass({ timeout: 30_000 });

    await page.getByTestId('listing-nav-prev').click();
    await expect(page).toHaveURL(/\/e2e-nav-b$/, { timeout: 30_000 });
  });

  test.describe('mobile bottom nav', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('direct open uses Previous and Next in the bottom bar', async ({ page }) => {
      test.setTimeout(180_000);
      await seedNavListings();
      await page.goto('/product/e2e-nav-b');
      await expect(page).toHaveURL(/\/e2e-nav-b$/, { timeout: 45_000 });
      const next = page.getByTestId('bottom-nav-next');
      const prev = page.getByTestId('bottom-nav-prev');
      await expect(async () => {
        expect(await next.getAttribute('href')).toMatch(/e2e-nav-c$/);
        expect(await prev.getAttribute('href')).toMatch(/e2e-nav-a$/);
      }).toPass({ timeout: 30_000 });
      await next.click();
      await expect(page).toHaveURL(/\/e2e-nav-c$/, { timeout: 30_000 });
    });
  });
});
