'use server';
/**
 * Want lists: watched listings (price-drop alerts). Saved searches live in ../saved-search.
 * Every call verifies the caller's ID token and only touches that uid's docs (Admin SDK), so this
 * works before the listing_watches firestore.rules are deployed; the rules only add owner-only reads.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { firestoreDb as db } from '@/lib/firebase/admin';
import { requireUidFromToken } from '@/lib/firebase/session-user';
import { checkRateLimit } from '@/lib/rate-limit-guard';
import { getProductUrl } from '@/lib/utils/url';
import { MAX_WATCHES_PER_USER, sanitizeTargetPrice, watchDocId } from '@/lib/wants/watch';

const WATCHES = 'listing_watches';

type Fail = { success: false; error: string };
const fail = (e: unknown): Fail => {
  const msg = e instanceof Error ? e.message : String(e || '');
  return { success: false, error: /unauthori|sign in|token/i.test(msg) ? 'Please sign in to watch listings.' : 'Something went wrong. Please try again.' };
};

export interface WatchedListing {
  id: string;
  productId: string;
  title: string;
  url: string | null;
  imageUrl: string | null;
  price: number | null;
  lastPrice: number;
  watchedPrice: number;
  targetPrice: number | null;
  alertsEnabled: boolean;
  status: string;
  createdAt: string | null;
}

const iso = (v: any): string | null => (v?.toDate ? v.toDate().toISOString() : typeof v === 'string' ? v : null);

/** Is the signed-in buyer watching this listing? */
export async function getWatchStatusAction(idToken: string, productId: string) {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!productId) return { success: true as const, watching: false, targetPrice: null };
    const snap = await db.collection(WATCHES).doc(watchDocId(uid, productId)).get();
    const d = snap.exists ? snap.data() || {} : null;
    return { success: true as const, watching: !!d, targetPrice: d ? sanitizeTargetPrice(d.targetPrice) : null };
  } catch (e) { return fail(e); }
}

/** Start (or update) watching a live listing. */
export async function watchListingAction(idToken: string, productId: string, opts: { targetPrice?: number | string | null } = {}) {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!productId || typeof productId !== 'string' || productId.length > 128) return { success: false as const, error: 'Unknown listing.' };
    if (!(await checkRateLimit('listing-watch', { limit: 60, windowSeconds: 3600, identifier: uid }))) {
      return { success: false as const, error: 'Too many changes. Try again later.' };
    }
    const p = await db.collection('products').doc(productId).get();
    const pd = p.exists ? p.data() || {} : null;
    if (!pd || pd.status !== 'available' || pd.isDraft === true) return { success: false as const, error: 'This listing is not available to watch.' };
    if (pd.sellerId === uid) return { success: false as const, error: "You can't watch your own listing." };
    const ref = db.collection(WATCHES).doc(watchDocId(uid, productId));
    const existing = await ref.get();
    const targetPrice = sanitizeTargetPrice(opts.targetPrice);
    if (!existing.exists) {
      const count = await db.collection(WATCHES).where('userId', '==', uid).count().get();
      if (count.data().count >= MAX_WATCHES_PER_USER) return { success: false as const, error: `You can watch up to ${MAX_WATCHES_PER_USER} listings. Remove one first.` };
      const price = Number(pd.price) || 0;
      await ref.set({
        userId: uid,
        productId,
        title: String(pd.title || '').slice(0, 200),
        watchedPrice: price,
        lastPrice: price,
        targetPrice,
        alertsEnabled: true,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await ref.set({ targetPrice, alertsEnabled: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    return { success: true as const, watching: true, targetPrice };
  } catch (e) { return fail(e); }
}

export async function unwatchListingAction(idToken: string, productId: string) {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!productId) return { success: true as const };
    await db.collection(WATCHES).doc(watchDocId(uid, productId)).delete();
    return { success: true as const };
  } catch (e) { return fail(e); }
}

export async function updateWatchAction(idToken: string, productId: string, patch: { targetPrice?: number | string | null; alertsEnabled?: boolean }) {
  try {
    const uid = await requireUidFromToken(idToken);
    const ref = db.collection(WATCHES).doc(watchDocId(uid, productId));
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.userId !== uid) return { success: false as const, error: 'Not found.' };
    const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    if ('targetPrice' in patch) update.targetPrice = sanitizeTargetPrice(patch.targetPrice);
    if (typeof patch.alertsEnabled === 'boolean') update.alertsEnabled = patch.alertsEnabled;
    await ref.set(update, { merge: true });
    return { success: true as const };
  } catch (e) { return fail(e); }
}

/** The buyer's watched listings with each listing's current price and status. */
export async function listWatchesAction(idToken: string): Promise<{ success: true; items: WatchedListing[] } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const snap = await db.collection(WATCHES).where('userId', '==', uid).limit(MAX_WATCHES_PER_USER).get();
    const watches = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    const refs = watches.map((w: any) => db.collection('products').doc(String(w.productId)));
    const products = new Map<string, any>();
    for (let i = 0; i < refs.length; i += 100) {
      const docs = await db.getAll(...refs.slice(i, i + 100));
      docs.forEach((d: any) => d.exists && products.set(d.id, { id: d.id, ...d.data() }));
    }
    const items: WatchedListing[] = watches.map((w: any) => {
      const p = products.get(String(w.productId));
      const status = !p ? 'removed' : p.isDraft === true ? 'unavailable' : String(p.status || 'unavailable');
      return {
        id: w.id,
        productId: String(w.productId),
        title: String(p?.title || w.title || 'Listing'),
        url: p ? getProductUrl({ ...p, id: p.id, title: String(p.title || '') }) : null,
        imageUrl: Array.isArray(p?.imageUrls) && typeof p.imageUrls[0] === 'string' ? p.imageUrls[0] : null,
        price: p && Number.isFinite(Number(p.price)) ? Number(p.price) : null,
        lastPrice: Number(w.lastPrice) || 0,
        watchedPrice: Number(w.watchedPrice ?? w.lastPrice) || 0,
        targetPrice: sanitizeTargetPrice(w.targetPrice),
        alertsEnabled: w.alertsEnabled !== false,
        status,
        createdAt: iso(w.createdAt),
      };
    });
    items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return { success: true, items };
  } catch (e) { return fail(e); }
}
