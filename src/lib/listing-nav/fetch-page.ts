/**
 * Fetch one page of a listing-nav source.
 *
 * Forward uses startAfter on the existing newest-first (createdAt-desc) indexes.
 * Backward cannot use endBefore + limitToLast: that needs an ascending
 * createdAt composite index we do not have. Instead it pages the same
 * newest-first query from the top and picks the ads that appear above the
 * current listing.
 */
import { collection, query, where, orderBy, limit, startAfter, getDocs, getDoc, doc } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { serializeFirestoreData } from '@/lib/utils/serialization';
import { normalizeCategory } from '@/lib/constants/marketplace';
import type { Product } from '@/lib/types';
import type { ListingNavEntry } from './index';
import type { DirectListingContext, PageFetcher, SequenceSource, SequenceState } from './sequence';
import { isNavigableListing, toNavEntry, contextFromProduct, collectAdsAboveCurrent } from './listing';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isCoinListing } from '@/lib/coin-listings';
import { getProductUrl } from '@/lib/utils/url';
import { directSequence, extendSequence, extendSequenceBack, mergeDirectionalExtensions } from './sequence';
import { withTimeout } from './timeout';

const PAGE_SIZE = 24;
/** Larger pages for the backward scan so we reach the current listing in fewer reads. */
const BACK_SCAN_SIZE = 100;
const BACK_SCAN_MAX_PAGES = 6;
const MEMORY_PAGE = 500;

function truthy(v: unknown) {
  return v === true || v === 'true';
}

function keepForSource(p: Product, params: Record<string, any>): boolean {
  if (!isNavigableListing(p)) return false;
  if (!truthy(params.tcgOnly) && isPokemonListing(p)) return false;
  if (!truthy(params.coinsOnly) && isCoinListing(p)) return false;
  return true;
}

function fromSnap(snap: { id: string; data: () => any }): Product {
  return serializeFirestoreData({ id: snap.id, ...snap.data() }) as Product;
}

function queryConstraints(params: Record<string, any>) {
  const constraints: any[] = [where('status', '==', 'available')];
  if (params.category) constraints.push(where('category', '==', normalizeCategory(params.category)));
  if (params.subCategory) constraints.push(where('subCategory', '==', params.subCategory));
  constraints.push(orderBy('createdAt', 'desc'));
  return constraints;
}

async function fetchFromLoadedSet(params: Record<string, any>, cursor: string | undefined, direction: 'forward' | 'back') {
  const { getProducts } = await import('@/services/product-service');
  const res = await getProducts({ ...params, lastId: undefined, limit: MEMORY_PAGE, page: 2 }, 'viewer');
  const list = (res.products || []).filter((p) => keepForSource(p, params));
  if (direction === 'back') {
    if (!cursor) return { entries: [] as ListingNavEntry[] };
    const { above } = collectAdsAboveCurrent(list, cursor);
    const slice = above.slice(-PAGE_SIZE);
    const entries = slice.map(toNavEntry).filter(Boolean) as ListingNavEntry[];
    const hasMore = above.length > slice.length;
    const nextCursor = hasMore && slice.length ? slice[0].id : undefined;
    return { entries, nextCursor };
  }
  const i = cursor ? list.findIndex((p) => p.id === cursor) : -1;
  if (cursor && i < 0) return { entries: [] as ListingNavEntry[] };
  const start = cursor ? i + 1 : 0;
  const slice = list.slice(start, start + PAGE_SIZE);
  const entries = slice.map(toNavEntry).filter(Boolean) as ListingNavEntry[];
  const hasMore = start + slice.length < list.length;
  const nextCursor = hasMore && slice.length ? slice[slice.length - 1].id : undefined;
  return { entries, nextCursor };
}

async function fetchForward(params: Record<string, any>, cursor: string | undefined) {
  const productsRef = collection(db, 'products');
  const constraints = queryConstraints(params);
  let finalQuery;
  if (cursor) {
    const cursorSnap = await getDoc(doc(db, 'products', cursor));
    if (!cursorSnap.exists()) return { entries: [] as ListingNavEntry[] };
    finalQuery = query(productsRef, ...constraints, startAfter(cursorSnap), limit(PAGE_SIZE));
  } else {
    finalQuery = query(productsRef, ...constraints, limit(PAGE_SIZE));
  }
  const snapshot = await getDocs(finalQuery);
  const products = snapshot.docs.map((d) => fromSnap(d)).filter((p) => keepForSource(p, params));
  const entries = products.map(toNavEntry).filter(Boolean) as ListingNavEntry[];
  const hasMore = snapshot.docs.length === PAGE_SIZE;
  const nextCursor = !hasMore || !snapshot.docs.length ? undefined : snapshot.docs[snapshot.docs.length - 1].id;
  return { entries, nextCursor };
}

/**
 * Previous for a direct open: page the existing createdAt-desc query from the
 * newest listing until we reach `cursor`, then return the ads that appeared
 * above it (the next-newer ones).
 */
async function fetchBackFromNewest(params: Record<string, any>, cursor: string) {
  const productsRef = collection(db, 'products');
  const constraints = queryConstraints(params);
  const scanned: Product[] = [];
  let found = false;
  let startAfterSnap: any = undefined;
  for (let page = 0; page < BACK_SCAN_MAX_PAGES && !found; page++) {
    const finalQuery = startAfterSnap
      ? query(productsRef, ...constraints, startAfter(startAfterSnap), limit(BACK_SCAN_SIZE))
      : query(productsRef, ...constraints, limit(BACK_SCAN_SIZE));
    const snapshot = await getDocs(finalQuery);
    if (snapshot.empty) break;
    const products = snapshot.docs.map((d) => fromSnap(d)).filter((p) => keepForSource(p, params));
    const seen = collectAdsAboveCurrent(products, cursor);
    scanned.push(...seen.above);
    found = seen.found;
    startAfterSnap = snapshot.docs[snapshot.docs.length - 1];
    if (snapshot.docs.length < BACK_SCAN_SIZE) break;
  }
  const entries = scanned.map(toNavEntry).filter(Boolean) as ListingNavEntry[];
  // The whole prefix above the current listing is known (we started at the newest),
  // so there is nothing newer left to page in this source.
  return { entries, nextCursor: undefined as string | undefined };
}

async function fetchByCursor(params: Record<string, any>, cursor: string | undefined, direction: 'forward' | 'back') {
  if (direction === 'back') {
    if (!cursor) return { entries: [] as ListingNavEntry[] };
    return fetchBackFromNewest(params, cursor);
  }
  return fetchForward(params, cursor);
}

export const fetchSequencePage: PageFetcher = async (source: SequenceSource, cursor, direction = 'forward') => {
  const params = source.params || {};
  if (truthy(params.coinsOnly) || truthy(params.tcgOnly)) {
    return fetchFromLoadedSet(params, cursor, direction);
  }
  return fetchByCursor(params, cursor, direction);
};

export async function loadListingProduct(id: string): Promise<Product | null> {
  const snap = await getDoc(doc(db, 'products', id));
  if (!snap.exists()) return null;
  return serializeFirestoreData({ id: snap.id, ...snap.data() }) as Product;
}

export async function seedDirectNeighbors(
  current: ListingNavEntry,
  ctx?: DirectListingContext,
  returnHref?: string,
): Promise<SequenceState> {
  const base = directSequence(current, returnHref, ctx);
  const [backward, forward] = await Promise.all([
    extendSequenceBack(base, fetchSequencePage, { want: 12, maxPages: 8 }),
    extendSequence(base, fetchSequencePage, { want: 12, maxPages: 8 }),
  ]);
  return mergeDirectionalExtensions(base, backward, forward, current.id);
}

export async function seedDirectNeighborsFromProduct(product: Product, returnHref?: string): Promise<SequenceState | null> {
  const entry = toNavEntry({ ...product, status: product.status || 'available', isDraft: (product as any).isDraft } as Product);
  // The current listing should still seed the sequence even if we are just about to
  // hide a sold one from neighbours — the buyer is already on it.
  const current: ListingNavEntry = entry || {
    id: product.id,
    url: getProductUrl({
      id: product.id,
      title: product.title || '',
      category: product.category,
      subCategory: product.subCategory,
      storefrontId: (product as any).storefrontId,
      brand: (product as any).brand,
      size: (product as any).size,
    }),
    image: product.imageUrls?.[0] || undefined,
  };
  try {
    // Cap the wait so a slow or unreachable Firestore (or a burst of Link
    // prefetches from the market ticker) cannot stall the listing page, and
    // cannot stall later navigations that share the same server.
    return await withTimeout(
      seedDirectNeighbors(current, contextFromProduct(product), returnHref),
      3_000,
      'listing-nav seed timed out',
    );
  } catch (e) {
    console.warn('[listing-nav] could not seed adjacent listings', e);
    return directSequence(current, returnHref, contextFromProduct(product));
  }
}
