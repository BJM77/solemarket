import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn, resetOwnerActionsListing, productStatus } from './helpers';

// Owner and super-admin get edit/delete icons on listing cards; other visitors do not.
// Public pages are cached, so the icons must appear only after client-side auth.
test.describe('listing card owner actions', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('owner sees icons and can delete; other users do not see them', async ({ page }) => {
    test.setTimeout(120_000);
    const id = await resetOwnerActionsListing();
    const sellerUrl = '/seller/e2e-seller';

    await page.goto(sellerUrl);
    await expect(page.getByText('E2E Owner Actions Card').first()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('listing-card-edit')).toHaveCount(0);
    await expect(page.getByTestId('listing-card-delete')).toHaveCount(0);

    await signIn(page, 'buyer@e2e.test', sellerUrl);
    await expect(page.getByText('E2E Owner Actions Card').first()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('listing-card-edit')).toHaveCount(0);
    await expect(page.getByTestId('listing-card-delete')).toHaveCount(0);

    await signIn(page, 'seller@e2e.test', sellerUrl);
    const edit = page.getByTestId('listing-card-edit').locator('visible=true');
    const trash = page.getByTestId('listing-card-delete').locator('visible=true');
    await expect(edit).toBeVisible({ timeout: 45_000 });
    await expect(edit).toHaveAttribute('href', `/sell/create?edit=${id}`);
    await expect(edit).toHaveAttribute('aria-label', 'Edit listing');
    await expect(trash).toBeVisible();
    await expect(trash).toHaveAttribute('aria-label', 'Delete listing');

    await trash.click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByText('Delete this listing?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('E2E Owner Actions Card').first()).toBeVisible();
    expect(await productStatus(id)).toBe('available');

    await page.getByTestId('listing-card-delete').locator('visible=true').click();
    await expect(page.getByRole('alertdialog').getByText('Delete this listing?')).toBeVisible();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Listing deleted').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`product-card-${id}`).locator('visible=true')).toHaveCount(0);
    expect(await productStatus(id)).toBe('deleted');
  });
});
