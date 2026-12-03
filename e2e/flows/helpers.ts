import { expect, Page } from '@playwright/test';

export const PASSWORD = 'e2e-Password-123';
export const flowsEnabled = process.env.E2E_EMULATORS === 'true';

export async function signIn(page: Page, email: string, redirect = '/') {
  await page.goto(`/sign-in?redirect=${encodeURIComponent(redirect)}`);
  const form = page.locator('form').filter({ has: page.locator('input[type="password"]') }).first();
  await form.locator('input[type="email"]').fill(email);
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
  // Protected routes need the server session cookie, which is set just after client sign-in.
  await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === 'session' || c.name === '__session'), { timeout: 30_000 }).toBe(true);
}

async function emulatorDb() {
  const { default: admin } = await import('firebase-admin');
  const projectId = process.env.GCLOUD_PROJECT || 'demo-benched';
  if (!projectId.startsWith('demo-')) throw new Error('Refusing to reset a non-demo project');
  process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
  const app = admin.apps.find((a) => a?.name === 'e2e-reset') || admin.initializeApp({ projectId }, 'e2e-reset');
  return { db: app.firestore(), admin };
}

/** Read a product's status straight from the emulator (source of truth for background jobs). */
export async function productStatus(id: string): Promise<string | undefined> {
  const { db } = await emulatorDb();
  return (await db.doc(`products/${id}`).get()).data()?.status;
}

/** Restore the seeded bulk drafts (emulator only) so the publish flow is repeatable. */
export async function resetDrafts() {
  const { db, admin } = await emulatorDb();
  const now = admin.firestore.FieldValue.serverTimestamp();
  for (let i = 1; i <= 3; i++) {
    await db.doc(`products/e2e-draft-${i}`).set({
      sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Collector Cards', subCategory: 'Pokemon',
      condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for e2e.',
      acceptsPayId: true, acceptsCash: true, createdAt: now, updatedAt: now,
      title: `E2E Draft Card ${i}`, price: 5 + i, status: 'draft', isDraft: true,
    });
  }
}

/** Fresh drafts for the batch edit flow (own ids so it never clashes with the publish flow). */
export const BATCH_DRAFT_IDS = ['e2e-batch-1', 'e2e-batch-2', 'e2e-batch-3', 'e2e-batch-4'];
export async function resetBatchDrafts() {
  const { db, admin } = await emulatorDb();
  const now = admin.firestore.FieldValue.serverTimestamp();
  for (const [i, id] of BATCH_DRAFT_IDS.entries()) {
    await db.doc(`products/${id}`).set({
      sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Collector Cards', subCategory: 'Basketball Cards',
      condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for e2e batch edit.',
      acceptsPayId: true, acceptsCash: true, createdAt: now, updatedAt: now,
      // The last one has no price, so bulk publish must skip it.
      title: `E2E Batch Card ${i + 1}`, price: i === BATCH_DRAFT_IDS.length - 1 ? 0 : 3 + i, status: 'draft', isDraft: true,
    });
  }
}

/** +61 E.164 for a test mobile like '0412 345 678' (guests give a name and mobile, no email). */
export function e164(mobile: string): string {
  const d = mobile.replace(/[^\d]/g, '');
  return d.startsWith('0') ? `+61${d.slice(1)}` : `+${d}`;
}

/** Fresh, unreserved guest listing and no leftover guest orders/form tickets (emulator only). */
export async function resetGuestListing(mobile: string, id = 'e2e-guest-1', extra: Record<string, unknown> = {}) {
  const { db, admin } = await emulatorDb();
  const now = admin.firestore.FieldValue.serverTimestamp();
  await db.doc(`products/${id}`).set({
    sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Collector Cards', subCategory: 'Pokemon',
    condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for e2e.',
    acceptsPayId: true, acceptsCash: true, createdAt: now, updatedAt: now,
    title: 'E2E Guest Checkout Card', price: 15, status: 'available', isDraft: false, isPrivate: false, checkoutHolds: [],
    ...extra,
  });
  const orders = await db.collection('orders').where('buyerPhone', '==', e164(mobile)).get();
  for (const d of orders.docs) await d.ref.delete();
  const byProduct = await db.collection('orders').where('productIds', 'array-contains', id).get();
  for (const d of byProduct.docs) await d.ref.delete();
  const tickets = await db.collection('guest_checkout_tickets').where('productId', '==', id).get();
  for (const d of tickets.docs) await d.ref.delete();
}

/** The guest's orders/requests, found by their mobile (emulator only). */
export async function ordersFor(mobile: string): Promise<any[]> {
  const { db } = await emulatorDb();
  const snap = await db.collection('orders').where('buyerPhone', '==', e164(mobile)).get();
  return snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
}

export async function productDoc(id: string): Promise<any> {
  const { db } = await emulatorDb();
  return (await db.doc(`products/${id}`).get()).data();
}

/** The listing with this exact title (emulator only). */
export async function productByTitle(title: string): Promise<any> {
  const { db } = await emulatorDb();
  const snap = await db.collection('products').where('title', '==', title).limit(1).get();
  return snap.empty ? undefined : { id: snap.docs[0].id, ...snap.docs[0].data() };
}

/** Remove (or restore) a seller's PayID in the emulator. */
export async function setSellerPayId(uid: string, payId: string | null) {
  const { db } = await emulatorDb();
  const ref = db.doc(`users/${uid}/private/payout`);
  if (payId) await ref.set({ payId, payIdType: 'phone', accountName: 'E2E Cash Seller' });
  else await ref.delete();
  await db.doc(`users/${uid}`).set({ payIdReady: !!payId }, { merge: true });
}

export async function orderPaymentSnapshot(orderId: string): Promise<any> {
  const { db } = await emulatorDb();
  return (await db.doc(`orders/${orderId}/private/payment`).get()).data();
}

/** Delete a guest's orders (emulator only) so open requests don't count against the shared CI IP. */
export async function deleteGuestOrders(mobile: string) {
  const { db } = await emulatorDb();
  const orders = await db.collection('orders').where('buyerPhone', '==', e164(mobile)).get();
  for (const d of orders.docs) await d.ref.delete();
}

/** Remove every seller-level and sitewide block for a mobile (emulator only). */
export async function deleteBlocksFor(mobile: string) {
  const { db } = await emulatorDb();
  const m = e164(mobile);
  for (const d of (await db.collection('seller_blocks').where('mobile', '==', m).get()).docs) await d.ref.delete();
  await db.doc(`blocked_mobiles/${m.slice(1)}`).delete();
}

export async function sellerBlocksFor(mobile: string): Promise<any[]> {
  const { db } = await emulatorDb();
  const snap = await db.collection('seller_blocks').where('mobile', '==', e164(mobile)).get();
  return snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
}

/** Sitewide block straight in the emulator (the admin page needs a superadmin login). */
export async function blockSitewide(mobile: string, reason = 'e2e') {
  const { db } = await emulatorDb();
  const m = e164(mobile);
  await db.doc(`blocked_mobiles/${m.slice(1)}`).set({ mobile: m, uids: [], reason, createdAtMs: Date.now() });
}

/** Clear per-hour rate-limit counters (emulator only): every CI guest shares one IP. */
export async function clearRateLimits() {
  const { db } = await emulatorDb();
  for (const d of (await db.collection('rate_limits').limit(500).get()).docs) await d.ref.delete();
}

export async function userDoc(uid: string): Promise<any> {
  const { db } = await emulatorDb();
  return (await db.doc(`users/${uid}`).get()).data();
}

export async function setUserPhone(uid: string, phoneNumber: string | null) {
  const { db, admin } = await emulatorDb();
  await db.doc(`users/${uid}`).set({ phoneNumber: phoneNumber ?? admin.firestore.FieldValue.delete() }, { merge: true });
}

/** Main-site sneaker listings for the Previous/Next sequence test (emulator only). */
export async function seedNavListings() {
  const { db, admin } = await emulatorDb();
  const base = {
    sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Sneakers', subCategory: 'E2ENavLine', condition: 'New', size: 'US 10',
    quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for the listing nav e2e.',
    acceptsPayId: true, acceptsCash: true, status: 'available', isDraft: false, isPrivate: false,
  };
  const at = (minsAgo: number) => admin.firestore.Timestamp.fromMillis(Date.now() - minsAgo * 60_000);
  const docs: [string, Record<string, unknown>][] = [
    ['e2e-nav-a', { title: 'E2E Nav Sneaker A', brand: 'E2ENav', price: 100, createdAt: at(1) }],
    ['e2e-nav-b', { title: 'E2E Nav Sneaker B', brand: 'E2ENav', price: 110, createdAt: at(2) }],
    ['e2e-nav-c', { title: 'E2E Nav Sneaker C', brand: 'E2ENav', price: 120, createdAt: at(3) }],
    ['e2e-nav-other', { title: 'E2E Nav Other Sneaker', brand: 'E2EOther', price: 90, createdAt: at(4) }],
  ];
  for (const [id, data] of docs) await db.doc(`products/${id}`).set({ ...base, ...data, updatedAt: at(0) });
}

/** Bronze / Gold sports cards for the cart deal-fill flow (emulator only). */
export async function seedTierListings() {
  const { db, admin } = await emulatorDb();
  const base = {
    sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Collector Cards', subCategory: 'Basketball',
    condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for tier-deal e2e.',
    acceptsPayId: true, acceptsCash: true, status: 'available', isDraft: false, isPrivate: false,
    multibuyEnabled: true, checkoutHolds: [],
  };
  const at = (minsAgo: number) => admin.firestore.Timestamp.fromMillis(Date.now() - minsAgo * 60_000);
  for (let i = 1; i <= 5; i++) {
    await db.doc(`products/e2e-bronze-${i}`).set({
      ...base, title: `E2E Bronze Card ${i}`, price: 6 + i, multiCardTier: 'bronze',
      createdAt: at(i), updatedAt: at(0),
    });
  }
  await db.doc('products/e2e-gold-1').set({
    ...base, title: 'E2E Gold Card 1', price: 18, multiCardTier: 'gold',
    createdAt: at(8), updatedAt: at(0),
  });
  await db.doc('products/e2e-bronze-other').set({
    ...base, sellerId: 'e2e-seller-cash', sellerName: 'E2E Cash Seller',
    title: 'E2E Other Seller Bronze', price: 7, multiCardTier: 'bronze',
    createdAt: at(9), updatedAt: at(0),
  });
}

/** A live listing used only by the owner-actions grid test (emulator only). */
export async function resetOwnerActionsListing(id = 'e2e-owner-actions-1') {
  const { db, admin } = await emulatorDb();
  const now = admin.firestore.FieldValue.serverTimestamp();
  await db.doc(`products/${id}`).set({
    sellerId: 'e2e-seller', sellerName: 'E2E Seller', category: 'Collector Cards', subCategory: 'Basketball Cards',
    condition: 'Near Mint', quantity: 1, imageUrls: ['/placeholder.png'], description: 'Seeded for owner-action e2e.',
    acceptsPayId: true, acceptsCash: true, createdAt: now, updatedAt: now,
    title: 'E2E Owner Actions Card', price: 21, status: 'available', isDraft: false, isPrivate: false,
  });
  return id;
}
