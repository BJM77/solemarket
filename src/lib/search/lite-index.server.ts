import 'server-only';
import { unstable_cache } from 'next/cache';
import { firestoreDb } from '@/lib/firebase/admin';
import { toFilterSourceRow, type FilterSourceRow } from '@/lib/filters/availability';
import { toSearchLite, type SearchLite } from '@/lib/search/inline';

/** Upper bound on live listings in the index (the catalogue is far smaller today). */
export const MAX_LIVE_ROWS = 3000;
/** Checked-in (sold) listings: only the most recent, so they can never crowd out live ones. */
export const MAX_SOLD_ROWS = 500;

export const SEARCH_INDEX_FIELDS = [
  'title', 'price', 'category', 'subCategory', 'brand', 'model', 'size', 'year', 'manufacturer',
  'gradingCompany', 'grade', 'cardNumber', 'player', 'keywords', 'createdAt', 'status', 'isDraft', 'storefrontId',
  'publicReleaseAt',
  // Used by filter availability (same query, never sent to the search-dropdown payload).
  'condition', 'multiCardTier', 'description',
];

async function loadSoldDocs() {
  const sold = firestoreDb.collection('products').where('status', '==', 'sold').select(...SEARCH_INDEX_FIELDS);
  try {
    // Uses the existing (status, createdAt desc) composite index.
    return (await sold.orderBy('createdAt', 'desc').limit(MAX_SOLD_ROWS).get()).docs;
  } catch (e) {
    console.warn('[search-lite] newest-sold query failed; using an unordered sold sample', e);
    return (await sold.limit(MAX_SOLD_ROWS).get()).docs;
  }
}

async function buildSearchAndFilterIndex(): Promise<{
  rows: SearchLite[];
  filterRows: FilterSourceRow[];
  builtAt: number;
  capped: boolean;
}> {
  const [live, sold] = await Promise.all([
    firestoreDb.collection('products')
      .where('status', '==', 'available')
      .select(...SEARCH_INDEX_FIELDS)
      .limit(MAX_LIVE_ROWS)
      .get(),
    loadSoldDocs(),
  ]);
  const rows: SearchLite[] = [];
  const filterRows: FilterSourceRow[] = [];
  const nowSec = Math.floor(Date.now() / 1000);
  for (const doc of live.docs) {
    const data = doc.data();
    const filter = toFilterSourceRow(data, nowSec);
    if (filter) filterRows.push(filter);
  }
  for (const doc of [...live.docs, ...sold]) {
    const row = toSearchLite(doc.id, doc.data());
    if (row) rows.push(row);
  }
  return { rows, filterRows, builtAt: Date.now(), capped: live.size >= MAX_LIVE_ROWS };
}

/**
 * The lite index shared by the header dropdown (/api/search/lite), the /browse?q=
 * results page, and filter-option availability: every live listing plus recent
 * checked-in ones. Live listings are read without an orderBy so legacy rows
 * missing createdAt are kept. Cached for 2 minutes and busted by
 * revalidateTag('products') on listing writes.
 *
 * Filter source rows are computed from the same query but are not returned by
 * loadSearchIndex, so the browser dropdown payload stays small.
 */
const loadCombinedIndex = unstable_cache(
  buildSearchAndFilterIndex,
  ['search-lite-index-v4'],
  { revalidate: 120, tags: ['products'] }
);

export async function loadSearchIndex(): Promise<{ rows: SearchLite[]; builtAt: number; capped: boolean }> {
  const { rows, builtAt, capped } = await loadCombinedIndex();
  return { rows, builtAt, capped };
}

export async function loadFilterSource(): Promise<{ filterRows: FilterSourceRow[]; builtAt: number }> {
  const { filterRows, builtAt } = await loadCombinedIndex();
  return { filterRows, builtAt };
}
