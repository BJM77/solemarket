import 'server-only';
import { unstable_cache } from 'next/cache';
import { firestoreDb } from '@/lib/firebase/admin';
import { isCardCategory } from '@/lib/constants/marketplace';
import { isPricedListing } from '@/lib/listings/listing-price';
import { getProductUrl } from '@/lib/utils/url';
import type { ListingLite } from '@/lib/collection/sets';

/** Upper bounds (the catalogue is far smaller today). */
const MAX_LIVE = 3000;
const MAX_SOLD = 500;

const FIELDS = ['title', 'price', 'category', 'subCategory', 'brand', 'model', 'manufacturer', 'year', 'cardNumber', 'player',
  'imageUrls', 'status', 'isDraft', 'storefrontId', 'createdAt'];

function toLite(id: string, d: any): ListingLite | null {
  if (!d || typeof d.title !== 'string' || !d.title.trim() || d.isDraft === true) return null;
  if (!isCardCategory(d.category)) return null;
  const status = d.status === 'sold' ? 'sold' : d.status === 'available' ? 'available' : null;
  if (!status) return null;
  if (status === 'available' && !isPricedListing(d)) return null;
  const year = Number(d.year);
  return {
    id,
    title: d.title.trim(),
    url: getProductUrl({ id, title: d.title, category: d.category, subCategory: d.subCategory, storefrontId: d.storefrontId, brand: d.brand }),
    price: Number(d.price) || 0,
    status,
    model: d.model ? String(d.model) : undefined,
    brand: d.brand ? String(d.brand) : undefined,
    manufacturer: d.manufacturer ? String(d.manufacturer) : undefined,
    subCategory: d.subCategory ? String(d.subCategory) : undefined,
    year: Number.isFinite(year) && year > 1800 ? year : null,
    cardNumber: d.cardNumber ? String(d.cardNumber) : undefined,
    player: d.player ? String(d.player) : undefined,
    imageUrl: Array.isArray(d.imageUrls) && typeof d.imageUrls[0] === 'string' ? d.imageUrls[0] : undefined,
  };
}

async function loadSold() {
  const sold = firestoreDb.collection('products').where('status', '==', 'sold').select(...FIELDS);
  try {
    // Existing (status, createdAt desc) composite index.
    return (await sold.orderBy('createdAt', 'desc').limit(MAX_SOLD).get()).docs;
  } catch {
    return (await sold.limit(MAX_SOLD).get()).docs;
  }
}

/**
 * Card listings for the set tracker: every live one (for "for sale on Benched") plus recent
 * sold ones (they only add cards to a community checklist). Public listing data only.
 * Cached 10 minutes and busted by revalidateTag('products') on listing writes.
 */
const loadSetListings = unstable_cache(
  async (): Promise<ListingLite[]> => {
    const [live, sold] = await Promise.all([
      firestoreDb.collection('products').where('status', '==', 'available').select(...FIELDS).limit(MAX_LIVE).get(),
      loadSold(),
    ]);
    const out: ListingLite[] = [];
    for (const doc of [...live.docs, ...sold]) {
      const row = toLite(doc.id, doc.data());
      if (row) out.push(row);
    }
    return out;
  },
  ['set-tracker-listings-v1'],
  { revalidate: 600, tags: ['products'] },
);

export async function getSetTrackerListings(): Promise<ListingLite[]> {
  try {
    return await loadSetListings();
  } catch (e) {
    console.error('[set-tracker] could not load listings', e);
    return [];
  }
}
