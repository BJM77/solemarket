import { describe, it, expect } from 'vitest';
import { filteredPageRobots, hasFilterParams } from './filtered-pages';

describe('filteredPageRobots', () => {
  it.each([
    [{ subCategory: 'Jordan', brand: 'Jordan' }],
    [{ q: 'Panini' }],
    [{ priceRange: '0-50' }],
    [{ sort: 'newest' }],
    [{ sizes: ['10', '11'] }],
    [{ category: 'Sneakers', search: 'jordan' }],
  ])('noindexes filtered variant %j', (params) => {
    expect(filteredPageRobots(params)).toEqual({ index: false, follow: true });
  });

  it.each([
    [{}],
    [undefined],
    [{ utm_source: 'facebook', fbclid: 'abc' }],
    [{ q: '' }],
    [{ q: undefined }],
  ])('leaves the clean page indexable %j', (params) => {
    expect(filteredPageRobots(params as any)).toBeUndefined();
    expect(hasFilterParams(params as any)).toBe(false);
  });
});
