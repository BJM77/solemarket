// Firestore rules tests for My Wants: watched listings (listing_watches/{uid}_{productId}) and
// saved searches (users/{uid}/saved_searches) are private to the buyer.
// Runs against the local Firestore emulator only (demo project, no credentials):
//   firebase emulators:exec --only firestore --project demo-benched-rules \
//     "node --test e2e/rules/wants-rules-check.mjs"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';

let env;
const OWNER = 'buyer-1';
const OTHER = 'buyer-2';
const WATCH_ID = `${OWNER}_p1`;
const watch = { userId: OWNER, productId: 'p1', lastPrice: 100, watchedPrice: 100, targetPrice: null, alertsEnabled: true };
const search = { userId: OWNER, name: 'Wembanyama Prizm', criteria: { player: 'Victor Wembanyama' }, alertsEnabled: true };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-benched-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: Number(process.env.FIRESTORE_PORT || 8080) },
  });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'listing_watches', WATCH_ID), watch);
    await setDoc(doc(ctx.firestore(), 'users', OWNER, 'saved_searches', 's1'), search);
  });
});

const ownerDb = () => env.authenticatedContext(OWNER).firestore();
const otherDb = () => env.authenticatedContext(OTHER).firestore();
const adminDb = () => env.authenticatedContext('admin-1', { role: 'admin' }).firestore();
const guestDb = () => env.unauthenticatedContext().firestore();
const watchRef = (db, id = WATCH_ID) => doc(db, 'listing_watches', id);
const myWatches = (db, uid = OWNER) => getDocs(query(collection(db, 'listing_watches'), where('userId', '==', uid)));
const searchRef = (db, id = 's1') => doc(db, 'users', OWNER, 'saved_searches', id);

test('owner can read and list their own watches', async () => {
  await assertSucceeds(getDoc(watchRef(ownerDb())));
  await assertSucceeds(myWatches(ownerDb()));
});
test('another signed-in user cannot read or list them', async () => {
  await assertFails(getDoc(watchRef(otherDb())));
  await assertFails(myWatches(otherDb()));
  await assertFails(getDocs(collection(otherDb(), 'listing_watches')));
});
test('signed-out visitors cannot read watches', async () => {
  await assertFails(getDoc(watchRef(guestDb())));
  await assertFails(getDocs(collection(guestDb(), 'listing_watches')));
});
test('admin can read watches (support)', async () => {
  await assertSucceeds(getDoc(watchRef(adminDb())));
});
test('owner can delete a watch; others cannot', async () => {
  await assertFails(deleteDoc(watchRef(otherDb())));
  await assertSucceeds(deleteDoc(watchRef(ownerDb())));
});
test('client writes to watches are refused (server actions validate and write)', async () => {
  await assertFails(setDoc(watchRef(ownerDb(), `${OWNER}_p2`), { ...watch, productId: 'p2' }));
  await assertFails(updateDoc(watchRef(ownerDb()), { lastPrice: 1 }));
  await assertFails(setDoc(watchRef(otherDb(), `${OTHER}_p1`), { ...watch, userId: OTHER }));
});
test('saved searches (card wants) are owner-only and server-written', async () => {
  await assertSucceeds(getDoc(searchRef(ownerDb())));
  await assertFails(getDoc(searchRef(otherDb())));
  await assertFails(getDoc(searchRef(guestDb())));
  await assertFails(setDoc(searchRef(ownerDb(), 's2'), search));
  await assertFails(updateDoc(searchRef(ownerDb()), { alertsEnabled: false }));
  await assertSucceeds(deleteDoc(searchRef(ownerDb())));
});
