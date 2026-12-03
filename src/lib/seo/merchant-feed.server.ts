import 'server-only';
import { unstable_cache } from 'next/cache';
import { firestoreDb } from '@/lib/firebase/admin';

/** Upper bound on listings read for the feed (Merchant Center free listings handle far more). */
const MAX_FEED_LISTINGS = 3000;

/** Only the fields the feed uses. */
const FEED_FIELDS = [
  'title', 'description', 'seoDescription', 'price', 'category', 'subCategory', 'brand', 'manufacturer', 'model',
  'size', 'colorway', 'color', 'styleCode', 'condition', 'imageUrls', 'status', 'isDraft', 'isPrivate',
  'inCollection', 'isReverseBidding', 'quantity', 'storefrontId', 'setName', 'pokemonCode', 'game', 'keywords', 'specs',
  'isDutchAuction', 'dutchAuctionDropAmount', 'dutchAuctionIntervalHours', 'dutchAuctionFloorPrice', 'dutchAuctionStartTime',
  'createdAt',
];

function plain(value: any): any {
  if (value && typeof value.toDate === 'function') return { seconds: Math.floor(value.toDate().getTime() / 1000), nanoseconds: 0 };
  return value;
}

/** Live listings for the feed, read only, cached for 15 minutes and busted with the 'products' tag. */
export const loadMerchantFeedListings = unstable_cache(
  async (): Promise<Array<{ id: string; data: Record<string, any> }>> => {
    const snap = await firestoreDb
      .collection('products')
      .where('status', '==', 'available')
      .where('isDraft', '==', false)
      .select(...FEED_FIELDS)
      .limit(MAX_FEED_LISTINGS)
      .get();
    return snap.docs.map((doc: any) => {
      const raw = doc.data() || {};
      const data: Record<string, any> = {};
      for (const k of Object.keys(raw)) data[k] = plain(raw[k]);
      return { id: doc.id as string, data };
    });
  },
  ['merchant-feed-listings-v1'],
  { revalidate: 900, tags: ['products'] }
);
