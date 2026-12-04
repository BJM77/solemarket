// Firestore rules tests for My Collection (users/{uid}/collection/{itemId}) and the set tracker
// (users/{uid}/tracked_sets/{setId}): private to the owner.
// Runs against the local Firestore emulator only (demo project, no credentials):
//   firebase emulators:exec --only firestore --project demo-benched-rules \
//     "node --test e2e/rules/collection-rules-check.mjs"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

let env;
const OWNER = 'collector-1';
const OTHER = 'collector-2';
const item = { ownerId: OWNER, title: '2023 Prizm Wembanyama #136', status: 'owned', valueHistory: [] };
const trackedSet = { ownerId: OWNER, year: '2023-24', setName: 'Panini Prizm', category: 'basketball', checklist: [], checklistSource: 'community', checklistComplete: false };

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
    await setDoc(doc(ctx.firestore(), 'users', OWNER, 'collection', 'c1'), item);
    await setDoc(doc(ctx.firestore(), 'users', OWNER, 'tracked_sets', 's1'), trackedSet);
  });
});

const ownerDb = () => env.authenticatedContext(OWNER).firestore();
const otherDb = () => env.authenticatedContext(OTHER).firestore();
const adminDb = () => env.authenticatedContext('admin-1', { role: 'admin' }).firestore();
const guestDb = () => env.unauthenticatedContext().firestore();
const ref = (db, id = 'c1', uid = OWNER) => doc(db, 'users', uid, 'collection', id);
const list = (db, uid = OWNER) => getDocs(collection(db, 'users', uid, 'collection'));

test('owner can read their own card and list their collection', async () => {
  await assertSucceeds(getDoc(ref(ownerDb())));
  await assertSucceeds(list(ownerDb()));
});
test('another signed-in user cannot read or list it', async () => {
  await assertFails(getDoc(ref(otherDb())));
  await assertFails(list(otherDb()));
});
test('signed-out visitors cannot read it (never public)', async () => {
  await assertFails(getDoc(ref(guestDb())));
  await assertFails(list(guestDb()));
});
test('admin can read (support)', async () => {
  await assertSucceeds(getDoc(ref(adminDb())));
  await assertSucceeds(list(adminDb()));
});
test('owner can delete their own card', async () => {
  await assertSucceeds(deleteDoc(ref(ownerDb())));
});
test('another user cannot delete it', async () => {
  await assertFails(deleteDoc(ref(otherDb())));
});
test('client writes are refused (server actions validate and write)', async () => {
  await assertFails(setDoc(ref(ownerDb(), 'c2'), item));
  await assertFails(updateDoc(ref(ownerDb()), { status: 'sold' }));
  await assertFails(setDoc(ref(otherDb(), 'x', OWNER), item));
});

// Set tracker
const setRef = (db, id = 's1', uid = OWNER) => doc(db, 'users', uid, 'tracked_sets', id);
const setList = (db, uid = OWNER) => getDocs(collection(db, 'users', uid, 'tracked_sets'));

test('tracked sets: owner can read and list their own', async () => {
  await assertSucceeds(getDoc(setRef(ownerDb())));
  await assertSucceeds(setList(ownerDb()));
});
test('tracked sets: other users and signed-out visitors cannot read or list them', async () => {
  await assertFails(getDoc(setRef(otherDb())));
  await assertFails(setList(otherDb()));
  await assertFails(getDoc(setRef(guestDb())));
  await assertFails(setList(guestDb()));
});
test('tracked sets: admin can read (support)', async () => {
  await assertSucceeds(getDoc(setRef(adminDb())));
});
test('tracked sets: only the owner can delete', async () => {
  await assertFails(deleteDoc(setRef(otherDb())));
  await assertSucceeds(deleteDoc(setRef(ownerDb())));
});
test('tracked sets: client writes are refused (server actions validate and write)', async () => {
  await assertFails(setDoc(setRef(ownerDb(), 's2'), trackedSet));
  await assertFails(updateDoc(setRef(ownerDb()), { checklistComplete: true }));
  await assertFails(setDoc(setRef(otherDb(), 'x', OWNER), trackedSet));
});
