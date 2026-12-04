import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn } from './helpers';

/** My Wants: card wants (saved searches) and watched listings with price-drop alerts. Private, noindex. */
const BUYER_UID = 'e2e-buyer';
const LISTING_ID = 'e2e-watch-1';

async function emulatorDb() {
  const { default: admin } = await import('firebase-admin');
  const projectId = process.env.GCLOUD_PROJECT || 'demo-benched';
  if (!projectId.startsWith('demo-')) throw new Error('Refusing to touch a non-demo project');
  process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
  const app = admin.apps.find((a) => a?.name === 'e2e-wants') || admin.initializeApp({ projectId }, 'e2e-wants');
  return { db: app.firestore(), admin };
}

async function resetWants() {
  const { db, admin } = await emulatorDb();
  const now = admin.firestore.FieldValue.serverTimestamp();
  const searches = await db.collection(`users/${BUYER_UID}/saved_searches`).get();
  await Promise.all(searches.docs.map((d) => d.ref.delete()));
  const watches = await db.collection('listing_watches').where('userId', '==', BUYER_UID).get();
  await Promise.all(watches.docs.map((d) => d.ref.delete()));
  const notes = await db.collection('notifications').where('recipientId', '==', BUYER_UID).get();
  await Promise.all(notes.docs.map((d) => d.ref.delete()));
  await db.doc('system_state/watch_alerts').delete();
  await db.doc(`products/${LISTING_ID}`).set({
    sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Collector Cards', subCategory: 'Basketball Cards',
    condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for e2e wants.',
    acceptsPayId: true, acceptsCash: true, createdAt: now, updatedAt: now,
    title: 'E2E Watch Card Wembanyama Prizm', price: 100, status: 'available', isDraft: false, isPrivate: false,
  });
  return db;
}

test.describe('My Wants', () => {
  test.use({ bypassCSP: true, viewport: { width: 1280, height: 900 } });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('signed-out visitors are sent to sign in', async ({ page }) => {
    await page.goto('/wants');
    await expect(page).toHaveURL(/\/sign-in\?redirect=(%2F|\/)wants/);
  });

  test('save a card want, watch a listing, and get a price-drop alert', async ({ page, request }) => {
    test.setTimeout(150_000);
    const db = await resetWants();
    await signIn(page, 'buyer@e2e.test', '/wants');
    await page.goto('/wants');
    await expect(page.getByTestId('wants-page')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

    // Card want with player, year, set and max price.
    await page.getByTestId('want-player').fill('Victor Wembanyama');
    await page.getByLabel('Year', { exact: true }).fill('2023');
    await page.getByLabel('Set', { exact: true }).fill('Prizm');
    await page.getByTestId('want-max-price').fill('500');
    await page.getByTestId('save-want').click();
    await expect(page.getByTestId('want-searches')).toContainText('2023 Victor Wembanyama Prizm under $500', { timeout: 30_000 });
    const saved = await db.collection(`users/${BUYER_UID}/saved_searches`).get();
    expect(saved.size).toBe(1);
    expect(saved.docs[0].data().criteria).toEqual({ player: 'Victor Wembanyama', setName: 'Prizm', yearRange: [2023, 2023], priceRange: [0, 500] });

    // Watch a listing from its page.
    await page.goto(`/product/${LISTING_ID}`);
    const watch = page.getByTestId('watch-price').locator('visible=true').first();
    await expect(watch).toBeEnabled({ timeout: 45_000 });
    await expect(watch).toHaveAttribute('aria-pressed', 'false');
    await watch.click();
    await expect(watch).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    const w = (await db.doc(`listing_watches/${BUYER_UID}_${LISTING_ID}`).get()).data();
    expect(w).toMatchObject({ userId: BUYER_UID, productId: LISTING_ID, lastPrice: 100, alertsEnabled: true });

    // Seller cuts the price; the alerts worker sends an in-app alert.
    const { admin } = await emulatorDb();
    await db.doc(`products/${LISTING_ID}`).update({ price: 75, oldPrice: 100, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    await expect.poll(async () => {
      await request.post('/api/jobs/saved-search-alerts');
      const n = await db.collection('notifications').where('recipientId', '==', BUYER_UID).get();
      return n.docs.map((d) => d.data()).filter((d) => d.kind === 'watch_price_drop').map((d) => d.message);
    }, { timeout: 60_000, intervals: [2_000, 5_000, 11_000] }).toEqual(['Now $75.00 (was $100.00).']);
    expect((await db.doc(`listing_watches/${BUYER_UID}_${LISTING_ID}`).get()).data()?.lastPrice).toBe(75);

    // My Wants shows the watch with the drop.
    await page.goto('/wants');
    await expect(page.getByTestId('watched-listings')).toContainText('E2E Watch Card Wembanyama Prizm', { timeout: 30_000 });
    await expect(page.getByTestId('watched-listings')).toContainText('Price dropped');
    await expect(page.getByTestId('watched-listings')).toContainText('$75.00');

    // Stop watching.
    await page.getByRole('button', { name: 'Stop watching E2E Watch Card Wembanyama Prizm' }).click();
    await expect(page.getByTestId('watched-listings')).toHaveCount(0, { timeout: 30_000 });
    await expect.poll(async () => (await db.doc(`listing_watches/${BUYER_UID}_${LISTING_ID}`).get()).exists, { timeout: 15_000 }).toBe(false);
  });
});
