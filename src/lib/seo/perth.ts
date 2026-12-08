import type { Product } from '@/lib/types';
import { isCoinListing } from '@/lib/coin-listings';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isListingIndexable } from '@/lib/seo/listing-status';

/**
 * Listings for the /perth page. Listings carry no location field, so this can't filter by
 * suburb: it shows main-site listings (cards and sneakers) whose seller hasn't turned off
 * local pickup, newest first. The page copy says pickup is arranged with each seller.
 */
export function perthPickupListings(products: Product[], limit = 24): Product[] {
  return products
    .filter((p) => !isCoinListing(p as any) && !isPokemonListing(p as any))
    .filter((p) => isListingIndexable(p as any))
    .filter((p) => (p as any).allowLocalPickup !== false)
    .sort((a, b) => createdMs(b) - createdMs(a))
    .slice(0, limit);
}

function createdMs(p: Product): number {
  const v = (p as any).createdAt;
  if (typeof v?.seconds === 'number') return v.seconds * 1000;
  if (typeof v?._seconds === 'number') return v._seconds * 1000;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string') return Date.parse(v) || 0;
  return 0;
}

export const PERTH_TITLE = 'Buy & Sell Basketball Cards and Sneakers in Perth';
export const PERTH_DESCRIPTION =
  'Basketball cards and sneakers from Benched sellers, with cash on pickup in Perth or PayID. Arrange pickup with the seller and inspect the item before you pay.';
