import { describe, it, expect } from 'vitest';
import { listingSeoState } from '../listing-status';

describe('listingSeoState', () => {
  it('indexes live listings as InStock', () => {
    expect(listingSeoState('available')).toEqual({ indexable: true, availability: 'https://schema.org/InStock' });
    expect(listingSeoState('on_hold').availability).toBe('https://schema.org/InStock');
    expect(listingSeoState('reserved').indexable).toBe(true);
    expect(listingSeoState(undefined).indexable).toBe(true);
  });
  it('marks available listings with no stock as OutOfStock but still indexable', () => {
    expect(listingSeoState('available', 0)).toEqual({
      indexable: true,
      availability: 'https://schema.org/OutOfStock',
    });
    expect(listingSeoState('available', 1).availability).toBe('https://schema.org/InStock');
  });
  it('marks sold listings SoldOut and noindex', () => {
    expect(listingSeoState('sold')).toEqual({ indexable: false, availability: 'https://schema.org/SoldOut' });
    expect(listingSeoState('sold', 0).availability).toBe('https://schema.org/SoldOut');
  });
  it('hides drafts and removed listings', () => {
    expect(listingSeoState('draft')).toEqual({ indexable: false, availability: 'https://schema.org/Discontinued' });
    expect(listingSeoState('removed').indexable).toBe(false);
  });
});

describe('isListingIndexable', () => {
  it('drops $0 listings, drafts and sold listings from search', async () => {
    const { isListingIndexable } = await import('../listing-status');
    expect(isListingIndexable({ status: 'available', price: 25 })).toBe(true);
    expect(isListingIndexable({ status: 'available', price: 0 })).toBe(false);
    expect(isListingIndexable({ status: 'available', price: '0' })).toBe(false);
    expect(isListingIndexable({ status: 'available', price: 25, isDraft: true })).toBe(false);
    expect(isListingIndexable({ status: 'sold', price: 25 })).toBe(false);
  });
});
