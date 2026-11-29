import { describe, it, expect } from 'vitest';
import { listingIdFromPath } from './index';
import { contextFromListingUrl } from './sequence';
import { isNavigableListing, contextFromProduct, collectAdsAboveCurrent } from './listing';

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

  it('direct-open Previous picks the ads above the current one from a newest-first list', () => {
    const newestFirst = [
      { id: 'new-1' },
      { id: 'new-2' },
      { id: 'current' },
      { id: 'older-1' },
      { id: 'older-2' },
    ];
    const { above, found } = collectAdsAboveCurrent(newestFirst, 'current');
    expect(found).toBe(true);
    // Immediate Previous is the last of "above" (the next-newer ad).
    expect(above.map((e) => e.id)).toEqual(['new-1', 'new-2']);
    expect(above[above.length - 1].id).toBe('new-2');
  });

  it('direct-open Previous stays empty when the current ad is already the newest', () => {
    const { above, found } = collectAdsAboveCurrent([{ id: 'current' }, { id: 'older' }], 'current');
    expect(found).toBe(true);
    expect(above).toEqual([]);
  });

  it('pages of a newest-first query can be joined until the current ad is found', () => {
    // Same walk fetchBackFromNewest uses: createdAt-desc pages, skip unsellable ads, stop at current.
    const pages = [
      [{ id: 'bb-newest' }, { id: 'sold', status: 'sold' }, { id: 'bb-2' }],
      [{ id: 'draft', isDraft: true }, { id: 'bb-3' }, { id: 'current' }, { id: 'bb-older' }],
    ];
    const scanned: { id: string }[] = [];
    let found = false;
    for (const raw of pages) {
      const navigable = raw.filter((p) => isNavigableListing(p as any));
      const seen = collectAdsAboveCurrent(navigable, 'current');
      scanned.push(...seen.above);
      found = seen.found;
      if (found) break;
    }
    expect(found).toBe(true);
    expect(scanned.map((e) => e.id)).toEqual(['bb-newest', 'bb-2', 'bb-3']);
    expect(scanned).not.toContainEqual({ id: 'sold', status: 'sold' });
    expect(scanned.map((e) => e.id)).not.toContain('draft');
    expect(scanned.map((e) => e.id)).not.toContain('current');
    expect(scanned.map((e) => e.id)).not.toContain('bb-older');
  });
});
