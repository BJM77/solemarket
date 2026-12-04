import 'server-only';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import type { Product } from '@/lib/types';
import { firestoreDb } from '@/lib/firebase/admin';
import { getLiveListings } from '@/lib/seo/landing-listings.server';
import { buildEntityIndex, type EntityIndex } from '@/lib/seo/card-entities';

/** Upper bound on sold listings scanned. */
const MAX_SOLD = 1500;

/** Only what the player/set pages need (title, price, sale date and the fields used to read the player and set). */
const SOLD_FIELDS = [
  'title', 'price', 'category', 'subCategory', 'brand', 'model', 'manufacturer', 'year', 'player', 'parallel',
  'status', 'isDraft', 'storefrontId', 'externalUrl', 'externalSource', 'soldAt', 'updatedAt', 'createdAt',
  'description', 'specs', 'keywords',
];

function plain(value: any): any {
  if (value && typeof value.toDate === 'function') {
    return { seconds: Math.floor(value.toDate().getTime() / 1000), nanoseconds: 0 };
  }
  return value;
}

/**
 * Listings that sold on Benched. Read-only, one equality filter (no composite index needed),
 * cached for 10 minutes and busted by revalidateTag('products') like the live listing read.
 */
const loadSold = unstable_cache(
  async (): Promise<Product[]> => {
    const snap = await firestoreDb.collection('products')
      .where('status', '==', 'sold')
      .select(...SOLD_FIELDS)
      .limit(MAX_SOLD)
      .get();
    return snap.docs.map((doc: any) => {
      const data = doc.data() || {};
      const out: Record<string, any> = { id: doc.id };
      for (const k of Object.keys(data)) out[k] = plain(data[k]);
      return out as Product;
    });
  },
  ['card-entities-sold-v1'],
  { revalidate: 600, tags: ['products'] }
);

/**
 * Player and set groups built from live listings plus Benched sales. If the sold read fails the
 * pages still work from live listings alone; if both fail the index is empty (pages 404 / noindex).
 */
export const getEntityIndex = cache(async (): Promise<EntityIndex> => {
  const [live, sold] = await Promise.all([
    getLiveListings(),
    loadSold().catch((e) => {
      console.error('[card-entities] failed to load sold listings', e);
      return [] as Product[];
    }),
  ]);
  return buildEntityIndex(live, sold);
});
