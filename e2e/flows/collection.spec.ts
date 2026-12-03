import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn } from './helpers';

/** My Collection: private per-user card records (users/{uid}/collection), noindex, behind sign-in. */
const BUYER_UID = 'e2e-buyer';

async function emulatorDb() {
  const { default: admin } = await import('firebase-admin');
  const projectId = process.env.GCLOUD_PROJECT || 'demo-benched';
  if (!projectId.startsWith('demo-')) throw new Error('Refusing to touch a non-demo project');
  process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
  const app = admin.apps.find((a) => a?.name === 'e2e-collection') || admin.initializeApp({ projectId }, 'e2e-collection');
  return { db: app.firestore(), admin };
}

async function resetCollection() {
  const { db, admin } = await emulatorDb();
  const col = db.collection(`users/${BUYER_UID}/collection`);
  const snap = await col.get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
  const now = admin.firestore.FieldValue.serverTimestamp();
  await col.doc('e2e-col-photo').set({
    ownerId: BUYER_UID, title: 'E2E Collection Card Luka PSA 10', player: 'Luka Doncic', year: 2018, set: 'Prizm',
    cardNumber: '280', gradingCompany: 'PSA', grade: '10', category: 'Collector Cards', subCategory: 'Basketball Cards',
    frontImageUrl: 'http://127.0.0.1:9199/v0/b/demo-benched.appspot.com/o/products%2Fe2e-buyer%2Fcollection%2Ffront.jpg?alt=media',
    backImageUrl: '', quantity: 1, tags: ['pc'], notes: '', status: 'owned', listingId: null,
    lastValue: null, valueHistory: [], source: 'manual', createdAt: now, updatedAt: now,
  });
}

test.describe('My Collection', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('signed-out visitors are sent to sign in', async ({ page }) => {
    await page.goto('/collection');
    await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fcollection|\/sign-in\?redirect=\/collection/);
  });

  test('add a card by hand, find it, and mark another for sale', async ({ page }) => {
    test.setTimeout(120_000);
    await resetCollection();
    await signIn(page, 'buyer@e2e.test', '/collection');
    await page.goto('/collection');
    await expect(page.getByTestId('collection-page')).toBeVisible({ timeout: 30_000 });
    // Private page: never indexed.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByTestId('collection-item')).toHaveCount(1);

    // Add by hand.
    await page.getByTestId('collection-add-btn').click();
    await expect(page.getByTestId('collection-add-page')).toBeVisible();
    await page.getByLabel('Player / character', { exact: true }).fill('Victor Wembanyama');
    await page.getByLabel('Year', { exact: true }).fill('2023');
    await page.getByLabel('Brand', { exact: true }).fill('Panini');
    await page.getByLabel('Set', { exact: true }).fill('Prizm');
    await page.getByLabel('Card number', { exact: true }).fill('136');
    await page.getByLabel('Tags', { exact: true }).fill('rookie, binder 1');
    await page.getByTestId('collection-save').click();
    await expect(page).toHaveURL(/\/collection\/[A-Za-z0-9]+$/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: /2023 Panini Prizm Victor Wembanyama #136/ })).toBeVisible();

    // Back on the list: both cards, and search narrows it.
    await page.goto('/collection');
    await expect(page.getByTestId('collection-item')).toHaveCount(2, { timeout: 30_000 });
    await page.getByTestId('collection-search').fill('wembanyama');
    await expect(page.getByTestId('collection-item')).toHaveCount(1);
    await page.getByTestId('collection-search').fill('');

    // Mark for sale: creates a draft listing (never live) linked to the card.
    await page.goto('/collection/e2e-col-photo');
    await page.getByTestId('collection-sell').click();
    await expect(page).toHaveURL(/\/sell\/create\?edit=/, { timeout: 30_000 });
    const { db } = await emulatorDb();
    const item = (await db.doc(`users/${BUYER_UID}/collection/e2e-col-photo`).get()).data();
    expect(item?.status).toBe('for-sale');
    expect(item?.listingId).toBeTruthy();
    const listing = (await db.doc(`products/${item?.listingId}`).get()).data();
    expect(listing?.status).toBe('draft');
    expect(listing?.sellerId).toBe(BUYER_UID);
    expect(listing?.collectionItemId).toBe('e2e-col-photo');
    expect(listing?.title).toBe('E2E Collection Card Luka PSA 10');
    await db.doc(`products/${item?.listingId}`).delete();
  });
});
