import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn, resetBatchDrafts, productDoc, productStatus, BATCH_DRAFT_IDS } from './helpers';

test.describe('draft review → batch edit, discard and publish all ready', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');
  test.beforeEach(async () => { await resetBatchDrafts(); });

  test('seller batch edits selected drafts, discards one and publishes the ready ones', async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page, 'seller@e2e.test');
    await page.evaluate((ids) => localStorage.setItem('benched:bulk-drafts', JSON.stringify(ids)), BATCH_DRAFT_IDS);
    await page.goto('/sell/drafts-review');

    const grid = page.getByTestId('draft-review-grid');
    await expect(grid.locator('input[aria-label="Title"]')).toHaveCount(4, { timeout: 30_000 });
    const card = (n: number) => grid.getByTestId(`draft-row-e2e-batch-${n}`);

    // Select cards 1 and 2 → batch edit targets the selection.
    await card(1).locator('input[aria-label="Select"]').check();
    await card(2).locator('input[aria-label="Select"]').check();
    await expect(grid.getByTestId('selected-count')).toHaveText('2 of 4 selected');
    await expect(grid.getByTestId('batch-scope-selected')).toBeChecked();

    await grid.getByTestId('batch-price').fill('12');
    await grid.getByTestId('batch-tier').selectOption('silver');
    await grid.getByTestId('batch-offers').selectOption('on');
    await grid.getByTestId('batch-review-btn').click();

    const dialog = page.getByTestId('batch-confirm');
    await expect(dialog).toContainText('Change 2 listings?');
    await expect(dialog).toContainText('Price → $12.00');
    await expect(dialog).toContainText('Make offer → on');
    await dialog.getByTestId('batch-confirm-apply').click();

    for (const id of ['e2e-batch-1', 'e2e-batch-2']) {
      await expect.poll(async () => (await productDoc(id))?.price, { timeout: 30_000 }).toBe(12);
      const d = await productDoc(id);
      expect(d).toMatchObject({ multiCardTier: 'silver', isNegotiable: true, status: 'draft', isDraft: true });
    }
    // Unselected cards are untouched.
    expect((await productDoc('e2e-batch-3'))?.price).toBe(5);

    // Discard card 2 (needs the confirm click).
    await card(1).locator('input[aria-label="Select"]').uncheck();
    await grid.getByTestId('discard-selected-btn').click();
    await expect(dialog).toContainText('Discard 1 draft?');
    await dialog.getByTestId('batch-confirm-apply').click();
    await expect.poll(() => productStatus('e2e-batch-2'), { timeout: 30_000 }).toBe('deleted');
    await expect(grid.locator('input[aria-label="Title"]')).toHaveCount(3);

    // Publish all ready: card 4 has no price, so it is skipped and reported.
    await grid.getByTestId('publish-all-background-btn').click();
    await expect(dialog).toContainText('Publish 2 listings?');
    await expect(dialog).toContainText('E2E Batch Card 4: No price');
    await dialog.getByTestId('batch-confirm-apply').click();
    await expect(page.getByTestId('batch-report')).toContainText('E2E Batch Card 4');

    for (const id of ['e2e-batch-1', 'e2e-batch-3']) {
      await expect.poll(() => productStatus(id), { timeout: 90_000 }).toBe('available');
    }
    expect(await productStatus('e2e-batch-4')).toBe('draft');
    await expect(grid.locator('input[aria-label="Title"]')).toHaveCount(1, { timeout: 30_000 });
  });
});
