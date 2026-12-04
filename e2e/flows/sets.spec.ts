import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn } from './helpers';

/** Set tracker (users/{uid}/tracked_sets) on top of My Collection: private, behind sign-in, noindex. */
const UID = 'e2e-seller-cash';
const LISTING_ID = 'e2e-sets-listing';

async function emulatorDb() {
  const { default: admin } = await import('firebase-admin');
  const projectId = process.env.GCLOUD_PROJECT || 'demo-benched';
  if (!projectId.startsWith('demo-')) throw new Error('Refusing to touch a non-demo project');
  process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
  const app = admin.apps.find((a) => a?.name === 'e2e-sets') || admin.initializeApp({ projectId }, 'e2e-sets');
  return { db: app.firestore(), admin };
}

async function seed() {
  const { db, admin } = await emulatorDb();
  for (const sub of ['collection', 'tracked_sets']) {
    const snap = await db.collection(`users/${UID}/${sub}`).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
  const now = admin.firestore.FieldValue.serverTimestamp();
  const card = {
    ownerId: UID, year: 2018, brand: 'Panini', set: 'Prizm', category: 'Collector Cards', subCategory: 'Basketball Cards',
    gradingCompany: 'Raw', grade: '', frontImageUrl: '', backImageUrl: '', quantity: 1, tags: [], notes: '', status: 'owned',
    listingId: null, lastValue: null, valueHistory: [], source: 'manual', createdAt: now, updatedAt: now,
  };
  await db.doc(`users/${UID}/collection/sets-luka`).set({ ...card, title: '2018 Panini Prizm Luka Doncic #280', player: 'Luka Doncic', cardNumber: '280' });
  await db.doc(`users/${UID}/collection/sets-nonum`).set({ ...card, title: '2018 Panini Prizm Mystery card', player: 'Mystery', cardNumber: '' });
  // A live Benched listing for a card the collector is missing.
  await db.doc(`products/${LISTING_ID}`).set({
    title: '2018-19 Panini Prizm Trae Young #78', price: 45, status: 'available', isDraft: false, isPrivate: false,
    category: 'Collector Cards', subCategory: 'Basketball Cards', brand: 'Panini', model: 'Prizm', year: 2018, cardNumber: '78',
    sellerId: 'e2e-sets-seller', sellerName: 'E2E Sets Seller', condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'],
    createdAt: now, updatedAt: now,
  });
}

test.describe('Set tracker', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('signed-out visitors are sent to sign in', async ({ page }) => {
    await page.goto('/collection/sets');
    await expect(page).toHaveURL(/\/sign-in\?redirect=/);
  });

  test('track a set from the collection, see missing cards for sale, paste a checklist', async ({ page }) => {
    test.setTimeout(150_000);
    await seed();
    try {
      await signIn(page, 'cashseller@e2e.test', '/collection/sets');
      await page.goto('/collection/sets');
      await expect(page.getByTestId('sets-page')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

      // Suggested from the two Prizm cards in the collection.
      await page.getByTestId('set-suggestions').getByRole('button', { name: /2018 Panini Prizm/ }).click();
      await expect(page).toHaveURL(/\/collection\/sets\/2018-panini-prizm$/, { timeout: 30_000 });
      await expect(page.getByTestId('set-detail')).toBeVisible({ timeout: 30_000 });

      // Community checklist: Luka (owned) + Trae Young (seen on Benched, for sale). Labelled partial.
      await expect(page.getByTestId('set-progress-sentence')).toHaveText('You own 1/2 of 2018 Panini Prizm Basketball (cards known so far)');
      await expect(page.getByTestId('checklist-source')).toContainText('Partial checklist');
      await expect(page.getByTestId('set-row')).toHaveCount(2);
      const forSale = page.getByTestId('set-row-for-sale');
      await expect(forSale).toHaveCount(1);
      await expect(forSale).toContainText('$45');
      await expect(forSale).toHaveAttribute('href', new RegExp(`/cards/.+/${LISTING_ID}$`));
      await expect(page.getByText(/no card number/)).toBeVisible();

      // Paste the full checklist.
      await page.getByTestId('paste-checklist-btn').click();
      await page.getByTestId('checklist-text').fill('1 LeBron James - Lakers\n78 Trae Young - Hawks RC\n280 Luka Doncic - Mavericks RC');
      await page.getByTestId('checklist-complete').click();
      await page.getByTestId('save-checklist').click();
      await expect(page.getByTestId('set-progress-sentence')).toHaveText('You own 1/3 of 2018 Panini Prizm Basketball', { timeout: 30_000 });
      await expect(page.getByTestId('checklist-source')).toContainText('Full checklist');
      await page.getByTestId('set-filter-missing').click();
      await expect(page.getByTestId('set-row')).toHaveCount(2);
      await page.getByTestId('set-filter-owned').click();
      await expect(page.getByTestId('set-row')).toHaveCount(1);
      await expect(page.getByTestId('set-row')).toContainText('Luka Doncic');

      // Stored privately under the owner, written by the server.
      const { db } = await emulatorDb();
      const doc = (await db.doc(`users/${UID}/tracked_sets/2018-panini-prizm`).get()).data();
      expect(doc).toMatchObject({ ownerId: UID, year: '2018', setName: 'Panini Prizm', checklistSource: 'import', checklistComplete: true });
      expect(doc?.checklist).toHaveLength(3);

      // The collection page shows the progress strip.
      await page.goto('/collection');
      await expect(page.getByTestId('collection-sets-strip')).toContainText('You own 1/3 of 2018 Panini Prizm Basketball', { timeout: 30_000 });
    } finally {
      const { db } = await emulatorDb();
      await db.doc(`products/${LISTING_ID}`).delete();
    }
  });
});
