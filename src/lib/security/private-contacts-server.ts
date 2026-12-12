import 'server-only';
import { firestoreDb } from '@/lib/firebase/admin';
import { mergeContact, type PrivateContact } from './private-contacts';

/** Read one contact record (vault first, legacy users/{uid} fallback). Never lists. */
export async function readPrivateContact(uid: string) {
  const [vault, user] = await Promise.all([
    firestoreDb.collection('private_contacts').doc(uid).get(),
    firestoreDb.collection('users').doc(uid).get(),
  ]);
  return mergeContact(vault.exists ? vault.data() : null, user.exists ? user.data() : null);
}

/** Seller phone for a buyer who is allowed to see it (vault first, then legacy). */
export async function readContactPhone(uid: string): Promise<string> {
  const c = await readPrivateContact(uid);
  return c.phoneNumber || '';
}

/** Writes only to the vault. Existing users/{uid} data is left untouched (no automatic migration). */
export async function writePrivateContact(uid: string, value: PrivateContact): Promise<void> {
  await firestoreDb.collection('private_contacts').doc(uid).set({ ...value, updatedAt: new Date() }, { merge: true });
}
