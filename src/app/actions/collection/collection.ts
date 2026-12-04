'use server';
/**
 * My Collection server actions. Every call verifies the caller's ID token and only ever
 * touches users/{uid}/collection for that uid (Admin SDK), so the collection works even
 * before the matching firestore.rules are deployed; the rules add owner-only client access.
 */
import { randomUUID } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { firestoreDb as db, storageAdmin } from '@/lib/firebase/admin';
import { requireUidFromToken } from '@/lib/firebase/session-user';
import { checkRateLimit } from '@/lib/rate-limit-guard';
import { serializeFirestoreData } from '@/lib/utils/serialization';
import {
  appendValuePoint, buildValueQuery, collectionImagePath, CHECK_ALL_MAX, COLLECTION_STATUSES,
  friendlyCollectionError, itemToListingFields, msUntilNextCheck, parseStorageDownloadUrl,
  pickItemsForCheckAll, sanitizeCollectionInput, statusFromListing,
  type CollectionItem, type CollectionSource, type CollectionStatus, type ValuePoint,
} from '@/lib/collection/item';

type Fail = { success: false; error: string };
const fail = (e: unknown): Fail => ({ success: false, error: friendlyCollectionError(e) });

const col = (uid: string) => db.collection('users').doc(uid).collection('collection');

function toItem(id: string, uid: string, raw: any): CollectionItem {
  const d = serializeFirestoreData(raw || {});
  const status: CollectionStatus = (COLLECTION_STATUSES as readonly string[]).includes(d.status) ? d.status : 'owned';
  return {
    ...sanitizeCollectionInput(d),
    title: String(d.title || 'Untitled card'),
    id,
    ownerId: uid,
    status,
    listingId: d.listingId || null,
    lastValue: d.lastValue || null,
    valueHistory: Array.isArray(d.valueHistory) ? d.valueHistory : [],
    source: (d.source as CollectionSource) || 'manual',
    createdAt: d.createdAt || null,
    updatedAt: d.updatedAt || null,
    soldAt: d.soldAt || null,
    legacyProductId: d.legacyProductId || null,
  };
}

async function loadOwnItem(uid: string, id: string) {
  if (!id || typeof id !== 'string' || id.includes('/')) throw new Error('Card not found.');
  const ref = col(uid).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Card not found.');
  return { ref, item: toItem(snap.id, uid, snap.data()) };
}

/**
 * SamCam uploads photos to the shared raw/ folder. Copy them into the owner's own folder
 * so the record doesn't depend on the scratch upload. Best effort: keeps the original URL on failure.
 */
async function adoptRawImage(uid: string, itemId: string, side: 'front' | 'back', url: string): Promise<string> {
  const parsed = url ? parseStorageDownloadUrl(url) : null;
  if (!parsed || !parsed.path.startsWith('raw/')) return url;
  try {
    const bucket = storageAdmin.bucket();
    if (bucket.name !== parsed.bucket) return url;
    const dest = collectionImagePath(uid, itemId, side);
    const token = randomUUID();
    await bucket.file(parsed.path).copy(bucket.file(dest));
    await bucket.file(dest).setMetadata({ contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } });
    return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  } catch (e) {
    console.warn('[collection] could not copy SamCam photo, keeping original URL', e);
    return url;
  }
}

export async function listCollectionAction(idToken: string): Promise<{ success: true; items: CollectionItem[]; legacyCount: number } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const snap = await col(uid).orderBy('createdAt', 'desc').limit(2000).get();
    let items: CollectionItem[] = snap.docs.map((d: any) => toItem(d.id, uid, d.data()));

    // Lazy "sold" sync: cards marked for sale whose listing sold (or was deleted).
    const linked = items.filter((i) => i.status === 'for-sale' && i.listingId);
    if (linked.length) {
      try {
        const snaps: any[] = [];
        for (let k = 0; k < linked.length; k += 100) {
          const refs = linked.slice(k, k + 100).map((i) => db.collection('products').doc(i.listingId as string));
          snaps.push(...(await db.getAll(...refs)));
        }
        const batch = db.batch();
        let changes = 0;
        snaps.forEach((s: any, idx: number) => {
          const item = linked[idx];
          const data = s.exists ? s.data() : null;
          if (data && data.sellerId !== uid) return; // never trust a listing that isn't theirs
          const next = statusFromListing(item.status, data);
          if ((next.status === item.status && !next.unlink) || changes >= 450) return;
          const patch: Record<string, unknown> = { status: next.status, updatedAt: FieldValue.serverTimestamp() };
          if (next.status === 'sold') patch.soldAt = FieldValue.serverTimestamp();
          if (next.unlink) patch.listingId = null;
          batch.update(col(uid).doc(item.id), patch);
          changes++;
          items = items.map((i) => (i.id === item.id ? { ...i, status: next.status, listingId: next.unlink ? null : i.listingId } : i));
        });
        if (changes) await batch.commit();
      } catch (e) {
        console.warn('[collection] listing sync skipped', e);
      }
    }

    let legacyCount = 0;
    try {
      const legacy = await db.collection('products').where('sellerId', '==', uid).where('status', '==', 'collection').limit(500).get();
      const imported = new Set(items.map((i) => i.legacyProductId).filter(Boolean));
      legacyCount = legacy.docs.filter((d: any) => !imported.has(d.id)).length;
    } catch { /* optional */ }

    return { success: true, items, legacyCount };
  } catch (e) {
    return fail(e);
  }
}

export async function getCollectionItemAction(idToken: string, id: string): Promise<{ success: true; item: CollectionItem } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { item } = await loadOwnItem(uid, id);
    return { success: true, item };
  } catch (e) {
    return fail(e);
  }
}

/** Create (no id) or update a card. Status/listing/value fields are server-managed and ignored here. */
export async function saveCollectionItemAction(idToken: string, input: Record<string, unknown>, id?: string, source: CollectionSource = 'manual'): Promise<{ success: true; id: string } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!(await checkRateLimit('collection-save', { limit: 120, windowSeconds: 600, identifier: uid }))) {
      return { success: false, error: 'Too many saves in a short time. Wait a minute and try again.' };
    }
    const fields = sanitizeCollectionInput(input || {});
    if (id) {
      const { ref, item } = await loadOwnItem(uid, id);
      // Photos are kept unless a new valid one was sent.
      const patch: Record<string, unknown> = { ...fields, updatedAt: FieldValue.serverTimestamp() };
      if (!fields.frontImageUrl) patch.frontImageUrl = item.frontImageUrl;
      if (!fields.backImageUrl) patch.backImageUrl = item.backImageUrl;
      if (!fields.captureOriginalUrls.length) patch.captureOriginalUrls = item.captureOriginalUrls;
      await ref.set(patch, { merge: true });
      return { success: true, id };
    }
    const ref = col(uid).doc();
    const src: CollectionSource = ['manual', 'autofast', 'samcam', 'import'].includes(source) ? source : 'manual';
    if (src === 'samcam') {
      [fields.frontImageUrl, fields.backImageUrl] = await Promise.all([
        adoptRawImage(uid, ref.id, 'front', fields.frontImageUrl),
        adoptRawImage(uid, ref.id, 'back', fields.backImageUrl),
      ]);
    }
    await ref.set({
      ...fields,
      ownerId: uid,
      status: 'owned',
      listingId: null,
      lastValue: null,
      valueHistory: [],
      source: src,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true, id: ref.id };
  } catch (e) {
    return fail(e);
  }
}

/** Owner sets a card back to owned, or marks it sold (e.g. sold somewhere else). */
export async function setCollectionItemStatusAction(idToken: string, id: string, status: 'owned' | 'sold'): Promise<{ success: true } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    if (status !== 'owned' && status !== 'sold') throw new Error('Invalid status.');
    const { ref } = await loadOwnItem(uid, id);
    await ref.set({ status, soldAt: status === 'sold' ? FieldValue.serverTimestamp() : null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { success: true };
  } catch (e) {
    return fail(e);
  }
}

/** Deletes the record only. Photos and any listing made from it are left alone. */
export async function deleteCollectionItemAction(idToken: string, id: string): Promise<{ success: true } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { ref } = await loadOwnItem(uid, id);
    await ref.delete();
    return { success: true };
  } catch (e) {
    return fail(e);
  }
}

async function valueOne(uid: string, ref: FirebaseFirestore.DocumentReference, item: CollectionItem): Promise<ValuePoint> {
  const { runPriceCheck } = await import('@/lib/price-intel/service');
  const query = buildValueQuery(item);
  const s = await runPriceCheck({ query, category: item.category, condition: item.gradingCompany !== 'Raw' && item.grade ? `${item.gradingCompany} ${item.grade}` : item.condition });
  const point: ValuePoint = {
    date: new Date().toISOString(),
    low: s.low, mid: s.median, high: s.high,
    source: 'price-check', sampleSize: s.sampleSize, confidence: s.confidence,
  };
  const valueHistory = appendValuePoint(item.valueHistory, point);
  await ref.set({ lastValue: point, valueHistory, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return point;
}

/** "Check value" for one card. Free comps only (Benched sales, eBay sold, TCG price sites), cached 24h. */
export async function checkCollectionValueAction(idToken: string, id: string): Promise<{ success: true; point: ValuePoint; valueHistory: ValuePoint[] } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { ref, item } = await loadOwnItem(uid, id);
    const wait = msUntilNextCheck(item.lastValue);
    if (wait > 0) {
      return { success: false, error: `This card was checked a moment ago. Try again in ${Math.ceil(wait / 60_000)} min.` };
    }
    if (!(await checkRateLimit('collection-value', { limit: 20, windowSeconds: 600, identifier: uid }))) {
      return { success: false, error: 'Too many value checks. Try again in a few minutes.' };
    }
    const point = await valueOne(uid, ref, item);
    return { success: true, point, valueHistory: appendValuePoint(item.valueHistory, point) };
  } catch (e) {
    return fail(e);
  }
}

/** "Check all": values up to CHECK_ALL_MAX unsold cards not checked in the last 6 hours. */
export async function checkAllCollectionValuesAction(idToken: string): Promise<{ success: true; checked: number; skipped: number; failed: number; remaining: number } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!(await checkRateLimit('collection-value-all', { limit: 4, windowSeconds: 3600, identifier: uid }))) {
      return { success: false, error: 'You have run "Check all" a few times this hour. Try again later.' };
    }
    const snap = await col(uid).limit(2000).get();
    const all: CollectionItem[] = snap.docs.map((d: any) => toItem(d.id, uid, d.data()));
    const due = pickItemsForCheckAll(all, Date.now(), Number.MAX_SAFE_INTEGER);
    const batch = due.slice(0, CHECK_ALL_MAX);
    let checked = 0, failed = 0;
    const queue = [...batch];
    const worker = async () => {
      while (queue.length) {
        const item = queue.shift()!;
        try { await valueOne(uid, col(uid).doc(item.id), item); checked++; } catch { failed++; }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const unsold = all.filter((i) => i.status !== 'sold').length;
    return { success: true, checked, failed, skipped: unsold - due.length, remaining: Math.max(0, due.length - batch.length) };
  } catch (e) {
    return fail(e);
  }
}

/**
 * "Mark for sale": creates a pre-filled DRAFT listing (never live) from the card, links it,
 * and returns its id so the client can open the normal edit/review form.
 */
export async function markCollectionItemForSaleAction(idToken: string, id: string): Promise<{ success: true; listingId: string } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { ref, item } = await loadOwnItem(uid, id);
    if (item.listingId) {
      const existing = await db.collection('products').doc(item.listingId).get();
      if (existing.exists && existing.data()?.sellerId === uid && existing.data()?.status !== 'deleted' && existing.data()?.status !== 'sold') {
        if (item.status !== 'for-sale') await ref.set({ status: 'for-sale', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return { success: true, listingId: item.listingId };
      }
    }
    if (item.status === 'sold') return { success: false, error: 'This card is marked sold. Change it back to owned first.' };
    if (!item.frontImageUrl) return { success: false, error: 'Add a front photo before listing this card.' };
    const { saveDraftListing } = await import('@/app/actions/seller/sell');
    const listingId = await saveDraftListing(idToken, itemToListingFields(item) as any);
    await ref.set({ status: 'for-sale', listingId, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { success: true, listingId };
  } catch (e) {
    return fail(e);
  }
}

/**
 * One-off import of the old "collection" (product docs with status 'collection' from the
 * earlier My Collection tab) into the private collection. The old docs are left untouched.
 */
export async function importLegacyCollectionAction(idToken: string): Promise<{ success: true; imported: number } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const [legacy, existing] = await Promise.all([
      db.collection('products').where('sellerId', '==', uid).where('status', '==', 'collection').limit(500).get(),
      col(uid).where('source', '==', 'import').limit(2000).get(),
    ]);
    const done = new Set(existing.docs.map((d: any) => d.data()?.legacyProductId).filter(Boolean));
    const batch = db.batch();
    let imported = 0;
    for (const d of legacy.docs) {
      if (done.has(d.id) || imported >= 400) continue;
      const p: any = d.data() || {};
      const urls: string[] = Array.isArray(p.imageUrls) ? p.imageUrls : [];
      const fields = sanitizeCollectionInput({
        title: p.title, player: p.player, year: p.year, set: p.model || p.set, cardNumber: p.cardNumber,
        parallel: p.parallel, gradingCompany: p.gradingCompany, grade: p.grade, condition: p.condition,
        brand: p.brand || p.manufacturer, category: p.category, subCategory: p.subCategory, description: p.description,
        frontImageUrl: urls[0], backImageUrl: urls[1], quantity: p.quantity,
      });
      batch.set(col(uid).doc(), {
        ...fields, ownerId: uid, status: 'owned', listingId: null, lastValue: null, valueHistory: [],
        source: 'import', legacyProductId: d.id,
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
      imported++;
    }
    if (imported) await batch.commit();
    return { success: true, imported };
  } catch (e) {
    return fail(e);
  }
}
