import { test, expect } from '@playwright/test';
import { flowsEnabled, resetGuestListing } from './helpers';

// A listing that once had a "contact the seller" hold keeps holdExpiresAt (a Firestore
// Timestamp). The server-rendered copy carries it as a plain { seconds } object, and calling
// .toDate() on that turned the whole listing page into a 500 (benched.au, 1 Dec 2026).
test.describe('listing with an old contact hold', () => {
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('expired and active holds both render the listing instead of a 500', async ({ page }) => {
    test.setTimeout(120_000);
    const { Timestamp } = await import('firebase-admin/firestore');
    const expired = Timestamp.fromMillis(Date.now() - 10 * 24 * 3600_000);
    const active = Timestamp.fromMillis(Date.now() + 30 * 60_000);

    await resetGuestListing('0400 000 901', 'e2e-held-expired', {
      title: 'E2E Old Hold Card', heldBy: 'someone-else', holdReason: 'checkout', holdExpiresAt: expired,
    });
    await resetGuestListing('0400 000 902', 'e2e-held-active', {
      title: 'E2E Active Hold Card', heldBy: 'someone-else', holdReason: 'checkout', holdExpiresAt: active,
    });

    const expiredRes = await page.goto('/product/e2e-held-expired');
    expect(expiredRes?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: /E2E Old Hold Card/ }).first()).toBeVisible({ timeout: 45_000 });

    const activeRes = await page.goto('/product/e2e-held-active');
    expect(activeRes?.status()).toBe(200);
    await expect(page.getByText(/Temporarily Reserved/i).first()).toBeVisible({ timeout: 45_000 });
  });
});
