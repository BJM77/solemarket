import { hasListingPrice } from '@/lib/listings/listing-price';

/**
 * How a listing should appear to search engines, based on its status.
 * Live listings are indexable and InStock. Available listings with no stock
 * stay indexable but are OutOfStock (so AI and Google are not told they can
 * still be bought). Sold listings keep their page (useful for price history
 * and inbound links) but are SoldOut and noindex. Anything else (draft,
 * removed, etc.) is noindex and Discontinued.
 */
export type ListingSeoState = {
  indexable: boolean;
  availability:
    | 'https://schema.org/InStock'
    | 'https://schema.org/OutOfStock'
    | 'https://schema.org/SoldOut'
    | 'https://schema.org/Discontinued';
};

export function listingSeoState(status: unknown, quantity?: number): ListingSeoState {
  const s = typeof status === 'string' ? status.toLowerCase() : '';
  if (s === 'available' || s === 'on_hold' || s === 'reserved' || s === '') {
    if (typeof quantity === 'number' && quantity <= 0) {
      return { indexable: true, availability: 'https://schema.org/OutOfStock' };
    }
    return { indexable: true, availability: 'https://schema.org/InStock' };
  }
  if (s === 'sold') return { indexable: false, availability: 'https://schema.org/SoldOut' };
  return { indexable: false, availability: 'https://schema.org/Discontinued' };
}

/**
 * Whether a listing page should be indexed: live (not sold/removed), not a draft,
 * and priced above $0. A $0 listing stays reachable but is noindex, has no Offer
 * in its structured data and is left out of the sitemaps, the AI feed and the grids.
 */
export function isListingIndexable(listing: { status?: unknown; quantity?: number; isDraft?: unknown; price?: unknown }): boolean {
  return listingSeoState(listing.status, listing.quantity).indexable
    && listing.isDraft !== true
    && hasListingPrice(listing.price);
}
