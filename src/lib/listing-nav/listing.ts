import type { Product } from '@/lib/types';
import { getProductUrl } from '@/lib/utils/url';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isCoinListing } from '@/lib/coin-listings';
import type { ListingNavEntry } from './index';
import type { DirectListingContext } from './sequence';

export function isNavigableListing(p: Partial<Product> | null | undefined): boolean {
  if (!p?.id || (p as any).isDraft) return false;
  const status = String((p as any).status || 'available').toLowerCase();
  return status === 'available';
}

export function toNavEntry(p: Product): ListingNavEntry | null {
  if (!isNavigableListing(p)) return null;
  return {
    id: p.id,
    url: getProductUrl({
      id: p.id,
      title: p.title || '',
      category: p.category,
      subCategory: p.subCategory,
      storefrontId: (p as any).storefrontId,
      brand: (p as any).brand,
      size: (p as any).size,
    }),
    image: p.imageUrls?.[0] || undefined,
  };
}

export function contextFromProduct(p: { category?: string; subCategory?: unknown; storefrontId?: unknown } | null | undefined): DirectListingContext {
  if (!p) return {};
  if (isCoinListing(p)) return { coinsOnly: true };
  if (isPokemonListing(p)) {
    const sub = typeof p.subCategory === 'string' && p.subCategory.trim() ? p.subCategory : 'Pokémon';
    return { tcgOnly: true, category: p.category, subCategory: sub };
  }
  const ctx: DirectListingContext = {};
  if (p.category) ctx.category = p.category;
  const sub = typeof p.subCategory === 'string' ? p.subCategory.trim() : '';
  if (sub) ctx.subCategory = sub;
  return ctx;
}

/**
 * From a newest-first list (the same order as the createdAt-desc browse query),
 * the ads "above" the current one are the ones that appeared before it.
 * Those are the Previous listings for a direct/shared/refreshed open.
 * If the current id has not been reached yet, every item seen so far is above it.
 * Sold, draft and unavailable ads should already have been left out of `newestFirst`.
 */
export function collectAdsAboveCurrent<T extends { id: string }>(
  newestFirst: T[],
  currentId: string,
): { above: T[]; found: boolean } {
  const i = newestFirst.findIndex((e) => e?.id === currentId);
  if (i < 0) return { above: newestFirst.filter((e) => e?.id), found: false };
  return { above: newestFirst.slice(0, i).filter((e) => e?.id), found: true };
}
