import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn, setUserPhone, userDoc } from './helpers';

// Runs against the Firebase emulators seeded by e2e/flows/seed.mjs (CI job e2e-flows).
test.describe('browse → checkout (PayID / cash)', () => {
  // Production CSP only allows Google endpoints; the emulators live on 127.0.0.1.
  test.use({ bypassCSP: true });
  // Serial: the mobile Buy check must run before the purchase marks the listing sold.
  test.describe.configure({ mode: 'serial' });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test.describe('mobile bottom nav', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('signed-in non-owner sees Buy in the centre slot', async ({ page }) => {
      await signIn(page, 'buyer@e2e.test');
      await page.goto('/product/e2e-live-1');
      // Runs before the purchase test so the listing is still available; wait on the nav button itself.
      await expect(page.getByTestId('bottom-nav-buy')).toBeVisible({ timeout: 45_000 });
      await expect(page.getByTestId('bottom-nav-buy')).toBeEnabled();
      await expect(page.getByTestId('bottom-nav-prev')).toBeVisible();
    });

    test('listing owner sees Edit (not Buy) in the centre slot', async ({ page }) => {
      await signIn(page, 'seller@e2e.test');
      await page.goto('/product/e2e-live-1');
      const edit = page.getByTestId('bottom-nav-edit');
      await expect(edit).toBeVisible({ timeout: 45_000 });
      await expect(edit).toHaveAttribute('href', '/sell/create?edit=e2e-live-1');
      await expect(page.getByTestId('bottom-nav-buy')).toHaveCount(0);
    });
  });

  test('buyer finds a listing and sends a cash-on-pickup request to the seller', async ({ page }) => {
    // A signed-in buyer without a mobile on their profile is asked for one (saved to the profile).
    await setUserPhone('e2e-buyer', null);
    await signIn(page, 'buyer@e2e.test');

    // Browse: the seeded listing is reachable from its legacy alias (redirects to canonical URL).
    await page.goto('/product/e2e-live-1');
    await expect(page.getByRole('heading', { name: /E2E Charizard Test Card/i }).first()).toBeVisible({ timeout: 30_000 });

    // Retry the click: a click before the listing has hydrated is a no-op (same as buyer-blocks).
    await expect(async () => {
      if (!/\/checkout/.test(new URL(page.url()).pathname)) {
        await page.getByRole('button', { name: /buy now/i }).first().click({ timeout: 5_000 });
      }
      await expect(page).toHaveURL(/\/checkout/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });

    const mobile = page.getByTestId('buyer-mobile-field');
    await expect(mobile).toBeVisible({ timeout: 30_000 });
    await mobile.locator('input').fill('0411 222 333');

    await page.locator('label[for="cash"]').click();
    const confirm = page.getByRole('button', { name: /confirm purchase/i });
    await expect(confirm).toBeDisabled();
    await page.locator('input[type="checkbox"][required]').first().check();
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page).toHaveURL(/\/checkout\/confirmation/, { timeout: 45_000 });
    // Checkout sends a request: nothing is reserved until the seller accepts.
    await expect(page.getByTestId('request-sent-heading')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('request-pending').first()).toBeVisible();
    expect((await userDoc('e2e-buyer'))?.phoneNumber).toBe('+61411222333');
  });

});
