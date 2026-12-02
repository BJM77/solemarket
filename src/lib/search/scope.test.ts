import { describe, expect, it } from 'vitest';
import { siteWideSearchScope } from './scope';

describe('siteWideSearchScope', () => {
  it('lets a plain keyword search on /browse find Pokémon and coin listings', () => {
    expect(siteWideSearchScope('pikachu')).toEqual({ includePokemon: true, includeCoins: true });
  });
  it('keeps category-scoped and empty searches on the main-site rules', () => {
    expect(siteWideSearchScope('')).toEqual({});
    expect(siteWideSearchScope('   ')).toEqual({});
    expect(siteWideSearchScope('lebron', 'Collector Cards')).toEqual({});
    expect(siteWideSearchScope('lebron', undefined, 'Rookies')).toEqual({});
  });
});
