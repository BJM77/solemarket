/**
 * Fetch one page of a listing-nav source. Forward uses startAfter (older in
 * the newest-first order). Backward uses endBefore + limitToLast on the same
 * descending createdAt indexes — no new composite index is required.
 */
import { collection, query, where, orderBy, limit, limitToLast, startAfter, endBefore, getDocs, getDoc, doc } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { serializeFirestoreData } from '@/lib/utils/serialization';
import { normalizeCategory } from '@/lib/constants/marketplace';
import type { Product } from '@/lib/types';
import type { ListingNavEntry } from './index';
import type { DirectListingContext, PageFetcher, SequenceSource, SequenceState } from './sequence';
import { isNavigableListing, toNavEntry, contextFromProduct } from './listing';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isCoinListing } from '@/lib/coin-listings';
import { getProductUrl } from '@/lib/utils/url';
import { directSequence, extendSequence, extendSequenceBack, mergeDirectionalExtensions } from './sequence';

const PAGE_SIZE = 24;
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

async function fetchFromLoadedSet(params: Record<string, any>, cursor: string | undefined, direction: 'forward' | 'back') {
  const { getProducts } = await import('@/services/product-service');
  const res = await getProducts({ ...params, lastId: undefined, limit: MEMORY_PAGE, page: 2 }, 'viewer');
  const list = (res.products || []).map((p) => p).filter((p) => keepForSource(p, params));
  const i = cursor ? list.findIndex((p) => p.id === cursor) : (direction === 'back' ? 0 : -1);
  if (cursor && i < 0) return { entries: [] as ListingNavEntry[] };
  const slice = direction === 'back'
    ? (cursor ? list.slice(0, i) : []).slice(-PAGE_SIZE)
    : list.slice(cursor ? i + 1 : 0, (cursor ? i + 1 : 0) + PAGE_SIZE);
  const entries = slice.map(toNavEntry).filter(Boolean) as ListingNavEntry[];
  const hasMore = direction === 'back'
    ? (cursor ? i : 0) > slice.length
    : (cursor ? i + 1 : 0) + slice.length < list.length;
  const nextCursor = !hasMore || !slice.length
    ? undefined
    : (direction === 'back' ? slice[0].id : slice[slice.length - 1].id);
  return { entries, nextCursor };
}

async function fetchByCursor(params: Record<string, any>, cursor: string | undefined, direction: 'forward' | 'back') {
  if (direction === 'back' && !cursor) return { entries: [] as ListingNavEntry[] };
  const productsRef = collection(db, 'products');
  const constraints: any[] = [where('status', '==', 'available')];
  if (params.category) constraints.push(where('category', '==', normalizeCategory(params.category)));
  if (params.subCategory) constraints.push(where('subCategory', '==', params.subCategory));
  constraints.push(orderBy('createdAt', 'desc'));

  let finalQuery;
  if (cursor) {
    const cursorSnap = await getDoc(doc(db, 'products', cursor));
    if (!cursorSnap.exists()) return { entries: [] as ListingNavEntry[] };
    finalQuery = direction === 'back'
      ? query(productsRef, ...constraints, endBefore(cursorSnap), limitToLast(PAGE_SIZE))
      : query(productsRef, ...constraints, startAfter(cursorSnap), limit(PAGE_SIZE));
  } else {
    finalQuery = query(productsRef, ...constraints, limit(PAGE_SIZE));
  }

  const snapshot = await getDocs(finalQuery);
  const products = snapshot.docs.map((d) => fromSnap(d)).filter((p) => keepForSource(p, params));
  const entries = products.map(toNavEntry).filter(Boolean) as ListingNavEntry[];
  const hasMore = snapshot.docs.length === PAGE_SIZE;
  const nextCursor = !hasMore || !snapshot.docs.length
    ? undefined
    : (direction === 'back' ? snapshot.docs[0].id : snapshot.docs[snapshot.docs.length - 1].id);
  return { entries, nextCursor };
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
    return await seedDirectNeighbors(current, contextFromProduct(product), returnHref);
  } catch (e) {
    console.warn('[listing-nav] could not seed adjacent listings', e);
    return directSequence(current, returnHref, contextFromProduct(product));
  }
}
