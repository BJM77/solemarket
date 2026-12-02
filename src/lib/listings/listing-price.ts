/**
 * Live listings need a real price. A $0 listing shows as "free" and InStock to
 * Google and AI search, so every publish path rejects it (reverse-bid / wanted
 * listings, which have no asking price, are the only exception).
 */
export const LISTING_PRICE_REQUIRED_MESSAGE = 'Set a price above $0 before listing.';

/** True when the value is a usable asking price (a finite number above 0). */
export function hasListingPrice(price: unknown): boolean {
  if (price === null || price === undefined || price === '') return false;
  const n = typeof price === 'number' ? price : Number(price);
  return Number.isFinite(n) && n > 0;
}

/** Error message for a listing that would go live without a price, or null when it's fine. */
export function listingPriceError(price: unknown, opts: { isReverseBidding?: boolean } = {}): string | null {
  if (opts.isReverseBidding) return null;
  return hasListingPrice(price) ? null : LISTING_PRICE_REQUIRED_MESSAGE;
}

/** Should search engines, the sitemap, the AI feed and listing grids treat this listing as for sale? */
export function isPricedListing(listing: { price?: unknown } | null | undefined): boolean {
  return Boolean(listing) && hasListingPrice(listing!.price);
}
