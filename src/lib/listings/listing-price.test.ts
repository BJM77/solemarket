import { describe, expect, it } from 'vitest';
import { hasListingPrice, isPricedListing, listingPriceError, LISTING_PRICE_REQUIRED_MESSAGE } from './listing-price';

describe('listing price rules', () => {
  it('accepts only finite prices above $0', () => {
    expect(hasListingPrice(25)).toBe(true);
    expect(hasListingPrice('3')).toBe(true);
    expect(hasListingPrice(0.01)).toBe(true);
    for (const bad of [0, -5, '0', '', null, undefined, NaN, Infinity, 'abc']) {
      expect(hasListingPrice(bad)).toBe(false);
    }
  });

  it('rejects a $0 or missing price when listing, except reverse-bid listings', () => {
    expect(listingPriceError(0)).toBe(LISTING_PRICE_REQUIRED_MESSAGE);
    expect(listingPriceError(undefined)).toBe(LISTING_PRICE_REQUIRED_MESSAGE);
    expect(listingPriceError(-1)).toBe(LISTING_PRICE_REQUIRED_MESSAGE);
    expect(listingPriceError(10)).toBeNull();
    expect(listingPriceError(0, { isReverseBidding: true })).toBeNull();
  });

  it('treats a $0 listing as not for sale', () => {
    expect(isPricedListing({ price: 0 })).toBe(false);
    expect(isPricedListing({ price: 12 })).toBe(true);
    expect(isPricedListing(null)).toBe(false);
  });
});
