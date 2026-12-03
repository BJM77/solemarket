// Firestore rules tests for the "live listing needs price > 0" rule.
// Runs against the local Firestore emulator only (demo project, no credentials):
//   firebase emulators:exec --only firestore --project demo-benched-rules \
//     "node --test e2e/rules/products-price-rules-check.mjs"
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

let env;
const SELLER = 'seller-1';
const base = (over = {}) => ({
  sellerId: SELLER,
  title: 'Test card',
  imageUrls: ['https://example.com/a.jpg'],
  price: 25,
  status: 'available',
  ...over,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-benched-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: Number(process.env.FIRESTORE_PORT || 8080) },
  });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const seed = (id, data) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'products', id), data));
const sellerDb = () => env.authenticatedContext(SELLER).firestore();
const adminDb = () => env.authenticatedContext('admin-1', { role: 'admin' }).firestore();
const ref = (db, id) => doc(db, 'products', id);

// ---- create ----
test('create: live listing at $0 is rejected', async () => {
  await assertFails(setDoc(ref(sellerDb(), 'p1'), base({ price: 0 })));
});
test('create: live listing with negative price is rejected', async () => {
  await assertFails(setDoc(ref(sellerDb(), 'p1'), base({ price: -5 })));
});
test('create: live listing with a positive price is allowed', async () => {
  await assertSucceeds(setDoc(ref(sellerDb(), 'p1'), base()));
});
test('create: $0 draft is allowed (not live)', async () => {
  await assertSucceeds(setDoc(ref(sellerDb(), 'p1'), base({ status: 'draft', price: 0 })));
});

// ---- update ----
test('update: publishing a $0 draft is rejected', async () => {
  await seed('p1', base({ status: 'draft', price: 0 }));
  await assertFails(updateDoc(ref(sellerDb(), 'p1'), { status: 'available' }));
});
test('update: publishing a draft with a positive price is allowed', async () => {
  await seed('p1', base({ status: 'draft', price: 0 }));
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p1'), { status: 'available', price: 10 }));
});
test('update: lowering a live listing to $0 is rejected', async () => {
  await seed('p1', base());
  await assertFails(updateDoc(ref(sellerDb(), 'p1'), { price: 0 }));
});
test('update: normal live price change is allowed', async () => {
  await seed('p1', base());
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p1'), { price: 30 }));
});
test('update: existing $0 live listing can still be edited without touching price', async () => {
  await seed('p1', base({ price: 0 }));
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p1'), { title: 'Better title' }));
});
test('update: existing $0 live listing can be marked sold / put on hold / deleted softly', async () => {
  await seed('p1', base({ price: 0 }));
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p1'), { status: 'sold' }));
  await seed('p2', base({ price: 0 }));
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p2'), { status: 'on_hold' }));
  await seed('p3', base({ price: 0 }));
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p3'), { status: 'deleted' }));
});
test('update: a held $0 listing can go back to available (price unchanged)', async () => {
  await seed('p1', base({ price: 0, status: 'on_hold' }));
  await assertSucceeds(updateDoc(ref(sellerDb(), 'p1'), { status: 'available' }));
});
test('update: a sold $0 listing cannot be relisted at $0', async () => {
  await seed('p1', base({ price: 0, status: 'sold' }));
  await assertFails(updateDoc(ref(sellerDb(), 'p1'), { status: 'available' }));
});
test('update: admin can edit an existing $0 live listing but not set a live price to $0', async () => {
  await seed('p1', base({ price: 0 }));
  await assertSucceeds(updateDoc(ref(adminDb(), 'p1'), { title: 'Admin edit' }));
  await seed('p2', base());
  await assertFails(updateDoc(ref(adminDb(), 'p2'), { price: 0 }));
});
test('update: other sellers still cannot edit the listing', async () => {
  await seed('p1', base());
  await assertFails(updateDoc(ref(env.authenticatedContext('someone-else').firestore(), 'p1'), { price: 12 }));
});
