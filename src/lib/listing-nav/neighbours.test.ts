import { describe, it, expect } from 'vitest';
import { listingIdFromPath } from './index';
import { contextFromListingUrl } from './sequence';
import { isNavigableListing, contextFromProduct } from './listing';

describe('listing nav', () => {
  it('parses listing ids', () => {
    expect(listingIdFromPath('/cards/some-card/abc123')).toBe('abc123');
    expect(listingIdFromPath('/product/xyz')).toBe('xyz');
    expect(listingIdFromPath('/pokemon/pikachu/abc123')).toBe('abc123');
    expect(listingIdFromPath('/browse')).toBeNull();
    expect(listingIdFromPath('/cards/foo')).toBeNull();
  });

  it('keeps available non-draft ads and skips sold, draft, or missing ids', () => {
    expect(isNavigableListing({ id: 'a', status: 'available' })).toBe(true);
    expect(isNavigableListing({ id: 'a' })).toBe(true);
    expect(isNavigableListing({ id: 'a', status: 'sold' })).toBe(false);
    expect(isNavigableListing({ id: 'a', status: 'unavailable' })).toBe(false);
    expect(isNavigableListing({ id: 'a', status: 'available', isDraft: true } as any)).toBe(false);
    expect(isNavigableListing({ status: 'available' } as any)).toBe(false);
  });

  it('uses the listing section so neighbours stay in the same catalogue', () => {
    expect(contextFromProduct({ category: 'Collector Cards', subCategory: 'Basketball Cards' }))
      .toEqual({ category: 'Collector Cards', subCategory: 'Basketball Cards' });
    expect(contextFromProduct({ category: 'Coins', storefrontId: 'coins' })).toEqual({ coinsOnly: true });
    expect(contextFromProduct({ category: 'Collector Cards', subCategory: 'Pokémon' })).toMatchObject({ tcgOnly: true });
    expect(contextFromListingUrl('/cards/x/y')).toEqual({ category: 'Collector Cards' });
  });
});
