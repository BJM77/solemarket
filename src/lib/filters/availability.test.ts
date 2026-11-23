import { describe, it, expect } from 'vitest';
import {
  brandOptionMatches,
  computeAvailability,
  conditionOptionMatches,
  gradeOptionMatches,
  isLiveFilterListing,
  leagueOptionMatches,
  modelOptionMatches,
  playerOptionMatches,
  rowsForContext,
  subCategoryOptionMatches,
  teamOptionMatches,
  toFilterSourceRow,
  visibleOptions,
  visiblePriceChips,
  withExtras,
  type FilterSourceRow,
} from './availability';

const nowSec = 1_700_000_000;

function row(over: Record<string, unknown> = {}) {
  return toFilterSourceRow({
    title: 'Air Jordan 1 Retro',
    price: 200,
    status: 'available',
    isDraft: false,
    category: 'Sneakers',
    brand: 'Jordan',
    size: 'US 10',
    ...over,
  }, nowSec)!;
}

function card(over: Record<string, unknown> = {}) {
  return toFilterSourceRow({
    title: '2023 Prizm LeBron James',
    price: 45,
    status: 'available',
    category: 'Collector Cards',
    subCategory: 'Basketball Cards',
    manufacturer: 'Panini',
    ...over,
  }, nowSec)!;
}

describe('live listing eligibility', () => {
  it('drops sold, draft, unreleased, empty-title and $0 listings', () => {
    const base = { title: 'Air Jordan 1', price: 200, status: 'available', category: 'Sneakers' };
    expect(isLiveFilterListing({ ...base, status: 'sold' })).toBe(false);
    expect(isLiveFilterListing({ ...base, isDraft: true })).toBe(false);
    expect(isLiveFilterListing({ ...base, title: '' })).toBe(false);
    expect(isLiveFilterListing({ ...base, price: 0 })).toBe(false);
    expect(isLiveFilterListing({ ...base, publicReleaseAt: { seconds: nowSec + 60 } }, nowSec)).toBe(false);
    expect(isLiveFilterListing(base, nowSec)).toBe(true);
    expect(toFilterSourceRow({ ...base, status: 'sold' }, nowSec)).toBeNull();
  });

  it('keeps legacy rows that omit isDraft', () => {
    expect(toFilterSourceRow({ title: 'Nike Dunk', price: 150, status: 'available', category: 'Sneakers' }, nowSec)).not.toBeNull();
  });
});

describe('storefront and category scoping', () => {
  it('keeps basketball, coins and Pokémon catalogues separate', () => {
    const jordan = row();
    const charizard = toFilterSourceRow({
      title: 'Charizard', price: 80, status: 'available', category: 'Collector Cards', subCategory: 'Pokémon',
    }, nowSec)!;
    const gold = toFilterSourceRow({
      title: '1oz Gold Kangaroo', price: 6400, status: 'available', category: 'Coins', storefrontId: 'coins',
    }, nowSec)!;
    expect(jordan.storefront).toBe('basketball');
    expect(charizard.storefront).toBe('pokemon');
    expect(gold.storefront).toBe('coins');

    const all = [jordan, charizard, gold];
    expect(rowsForContext(all, { storefront: 'basketball' }).map((r) => r.title)).toEqual(['Air Jordan 1 Retro']);
    expect(rowsForContext(all, { storefront: 'pokemon' }).map((r) => r.title)).toEqual(['Charizard']);
    expect(rowsForContext(all, { storefront: 'coins' }).map((r) => r.title)).toEqual(['1oz Gold Kangaroo']);
  });

  it('on /cards, sneaker sizes and brands do not count', () => {
    const avail = computeAvailability([row({ size: 'US 10' }), card({ gradingCompany: 'PSA', grade: '10' })], {
      storefront: 'basketball',
      category: 'Collector Cards',
    });
    expect(avail.sizes).toEqual([]);
    expect(avail.brands).toEqual([]);
    expect(avail.gradingCompanies).toContain('psa');
  });

  it('on /shoes, card grades do not count and sneaker sizes do', () => {
    const avail = computeAvailability([row({ size: 'US 11' }), card({ gradingCompany: 'PSA', grade: '10' })], {
      storefront: 'basketball',
      category: 'Sneakers',
    });
    expect(avail.sizes).toEqual(['11']);
    expect(avail.gradingCompanies).toEqual([]);
    expect(avail.brands).toContain('jordan');
  });
});

describe('brand matching (same as the quick-chip OR)', () => {
  it('treats Yeezy as available when it is only in the model or title, even if the brand is Adidas', () => {
    const listing = row({
      title: "Adidas Yeezy Boost 350 V2 'Zebra'",
      brand: 'Adidas',
      model: 'Yeezy Boost 350 V2',
      subCategory: "Men's Sneakers",
      keywords: ['adidas', 'yeezy', 'boost', '350'],
    });
    expect(brandOptionMatches(listing, 'Yeezy')).toBe(true);
    expect(brandOptionMatches(listing, 'Adidas')).toBe(true);
    expect(brandOptionMatches(listing, 'Jordan')).toBe(false);
    const avail = computeAvailability([listing], { storefront: 'basketball', category: 'Sneakers' });
    expect(avail.brands).toEqual(expect.arrayContaining(['yeezy', 'adidas']));
    expect(avail.brands).not.toContain('jordan');
    expect(avail.models).toContain('yeezy 350');
  });

  it('hides Yeezy when no live listing would match the chip', () => {
    const listing = row({ title: 'Nike Dunk Low', brand: 'Nike', model: 'Dunk Low' });
    expect(brandOptionMatches(listing, 'Yeezy')).toBe(false);
    const avail = computeAvailability([listing], { storefront: 'basketball', category: 'Sneakers' });
    expect(avail.brands).toEqual(['nike']);
    expect(avail.brands).not.toContain('yeezy');
  });

  it('matches brand and sub-category case-insensitively', () => {
    expect(brandOptionMatches(row({ brand: 'jordan' }), 'Jordan')).toBe(true);
    expect(brandOptionMatches(row({ brand: 'Nike', subCategory: 'YEEZY' }), 'Yeezy')).toBe(true);
  });

  it('does not treat the word "other" in a description as the Other brand', () => {
    const listing = row({ title: 'Nike Dunk', brand: 'Nike', description: 'some other colourway' });
    expect(brandOptionMatches(listing, 'Other')).toBe(false);
    expect(brandOptionMatches(row({ brand: 'Other' }), 'Other')).toBe(true);
  });
});

describe('other option matchers', () => {
  it('matches models from the title the same way the grid does', () => {
    expect(modelOptionMatches(row({ title: 'Nike Dunk Low Panda', model: 'Dunk' }), 'Dunk Low')).toBe(true);
    expect(modelOptionMatches(row({ title: 'Air Force 1 Low', model: '' }), 'Air Force 1')).toBe(true);
    expect(modelOptionMatches(row({ title: 'Air Jordan 4 Retro', model: 'Air Jordan 4' }), 'Air Jordan 1')).toBe(false);
    expect(modelOptionMatches(row({ title: 'Air Jordan 11 Retro', model: 'Air Jordan 11' }), 'Air Jordan 1')).toBe(false);
    expect(modelOptionMatches(row({ title: "Yeezy Boost 350 V2", model: 'Yeezy Boost 350 V2' }), 'Yeezy 350')).toBe(true);
  });

  it('matches card sub-categories only on the stored sub-category, not the title', () => {
    const lebron = card({ title: 'LeBron James Rookie', subCategory: 'Basketball Cards' });
    expect(subCategoryOptionMatches(lebron, 'Basketball Cards')).toBe(true);
    expect(subCategoryOptionMatches(lebron, 'LeBron')).toBe(false);
    expect(subCategoryOptionMatches(lebron, 'Rookies')).toBe(false);
  });

  it('matches conditions case-insensitively and exactly', () => {
    expect(conditionOptionMatches(row({ condition: 'New with Box' }), 'New with Box')).toBe(true);
    expect(conditionOptionMatches(row({ condition: 'new with box' }), 'New with Box')).toBe(true);
    expect(conditionOptionMatches(row({ condition: 'Used' }), 'New with Box')).toBe(false);
  });

  it('matches PSA 10 / BGS 9.5 / Raw the same way the grid does', () => {
    expect(gradeOptionMatches(card({ gradingCompany: 'PSA', grade: '10' }), 'PSA 10')).toBe(true);
    expect(gradeOptionMatches(card({ gradingCompany: 'PSA', grade: 'PSA 10' }), 'PSA 10')).toBe(true);
    expect(gradeOptionMatches(card({ gradingCompany: 'PSA', grade: '9' }), 'PSA 10')).toBe(false);
    expect(gradeOptionMatches(card({ gradingCompany: 'BGS', grade: '9.5' }), 'BGS 9.5')).toBe(true);
    expect(gradeOptionMatches(card({ title: 'Raw LeBron', grade: '', gradingCompany: '' }), 'Raw')).toBe(true);
    expect(gradeOptionMatches(card({ gradingCompany: 'PSA', grade: '10' }), 'Raw')).toBe(false);
  });

  it('uses whole-word league matching so WNBA does not count as NBA', () => {
    expect(leagueOptionMatches(card({ title: '2024 WNBA Prizm' }), 'WNBA')).toBe(true);
    expect(leagueOptionMatches(card({ title: '2024 WNBA Prizm' }), 'NBA')).toBe(false);
    expect(leagueOptionMatches(card({ title: '2023 NBA Hoops' }), 'NBA')).toBe(true);
  });

  it('matches teams by official nicknames in the title', () => {
    expect(teamOptionMatches(card({ title: 'LeBron James Lakers Prizm' }), 'la-purple-gold')).toBe(true);
    expect(teamOptionMatches(card({ title: 'LeBron James Lakers Prizm' }), 'la-red-blue')).toBe(false);
    expect(teamOptionMatches(card({ title: 'Jayson Tatum Celtics' }), 'boston')).toBe(true);
  });

  it('matches players by their full name in the title or description', () => {
    expect(playerOptionMatches(card({ title: '2023 Prizm LeBron James' }), 'LeBron James')).toBe(true);
    expect(playerOptionMatches(card({ title: '2023 Prizm Steph Curry' }), 'Stephen Curry')).toBe(false);
    expect(playerOptionMatches(card({ title: 'Base card', description: 'featuring Stephen Curry' }), 'Stephen Curry')).toBe(true);
  });
});

describe('computeAvailability', () => {
  it('only lists deal tiers that have a live tiered listing in context', () => {
    const bronze = card({ title: 'Bronze deal card', multiCardTier: 'bronze' });
    const sneaker = row();
    const avail = computeAvailability([bronze, sneaker], { storefront: 'basketball', category: 'Collector Cards' });
    expect(avail.dealTiers).toEqual(['bronze']);
    expect(computeAvailability([sneaker], { storefront: 'basketball', category: 'Collector Cards' }).dealTiers).toEqual([]);
  });

  it('only lists a price chip when a live listing falls in that range', () => {
    const cheap = card({ title: 'Cheap card', price: 30 });
    const mid = row({ price: 350 });
    expect(computeAvailability([cheap], { storefront: 'basketball' }).priceChips).toEqual(['0-200', '0-500']);
    expect(computeAvailability([mid], { storefront: 'basketball' }).priceChips).toEqual(['0-500']);
    expect(computeAvailability([row({ price: 800 })], { storefront: 'basketball' }).priceChips).toEqual([]);
  });

  it('collects sneaker sizes from whatever spelling is stored', () => {
    const avail = computeAvailability([
      row({ size: 'US 10' }),
      row({ title: 'Other Jordan', size: 'us10.5' }),
      row({ title: 'Unused 15', size: '15', status: 'sold' }),
    ].filter(Boolean) as FilterSourceRow[], { storefront: 'basketball', category: 'Sneakers' });
    expect(avail.sizes).toEqual(['10', '10.5']);
  });
});

describe('visibleOptions fallback and selected-always-shown', () => {
  it('hides empty options, keeps a selected empty option, and falls back to the static list when availability failed to load', () => {
    expect(visibleOptions(['Jordan', 'Nike', 'Adidas', 'Yeezy'], ['jordan', 'nike'])).toEqual(['Jordan', 'Nike']);
    expect(visibleOptions(['Jordan', 'Nike', 'Adidas', 'Yeezy'], ['jordan'], ['Yeezy'])).toEqual(['Jordan', 'Yeezy']);
    expect(visibleOptions(['Jordan', 'Nike', 'Yeezy'], undefined)).toEqual(['Jordan', 'Nike', 'Yeezy']);
    expect(visibleOptions(['Jordan', 'Nike', 'Yeezy'], null, ['Yeezy'])).toEqual(['Jordan', 'Nike', 'Yeezy']);
    expect(visibleOptions(['Jordan'], ['jordan'], ['New Balance'])).toEqual(['Jordan', 'New Balance']);
  });

  it('keeps a selected price chip even when no listing is in that range', () => {
    expect(visiblePriceChips(['0-200']).map((p) => p.label)).toEqual(['Under $200']);
    expect(visiblePriceChips(['0-200'], [0, 500]).map((p) => p.id)).toEqual(['0-200', '0-500']);
    expect(visiblePriceChips(undefined).map((p) => p.id)).toEqual(['0-200', '0-500']);
  });
});

describe('options built from live listings', () => {
  const shoe = (over: Record<string, unknown> = {}) => toFilterSourceRow({
    title: 'Saucony Shadow 6000',
    price: 180,
    status: 'available',
    category: 'Sneakers',
    size: 'US 10',
    ...over,
  }, 1_700_000_000)!;

  it('adds a brand nobody curated, in one tidy spelling, after the curated brands', () => {
    const rows = [
      shoe({ brand: 'saucony' }),
      shoe({ brand: 'Saucony ' }),
      shoe({ brand: 'SAUCONY' }),
      shoe({ brand: 'Nike', title: 'Nike Dunk Low' }),
      shoe({ brand: 'On Running', title: 'On Cloud 5' }),
      shoe({ brand: 'Other', title: 'Mystery shoe' }),
      shoe({ brand: 'N/A', title: 'Plain shoe' }),
    ];
    const a = computeAvailability(rows, { storefront: 'basketball', category: 'Sneakers' });
    expect(a.extras?.brands).toEqual(['On Running', 'Saucony']);
    expect(a.brands).toEqual(expect.arrayContaining(['nike', 'saucony', 'on running']));
    expect(withExtras(['Jordan', 'Nike', 'Other'], a, 'brands')).toEqual(['Jordan', 'Nike', 'Other', 'On Running', 'Saucony']);
    const shown = visibleOptions(withExtras(['Jordan', 'Nike', 'Other'], a, 'brands'), a.brands);
    expect(shown).toEqual(['Nike', 'Other', 'On Running', 'Saucony']);
    // The option filters with the same case-insensitive brand match the grid uses.
    expect(rows.filter((r) => brandOptionMatches(r, 'Saucony'))).toHaveLength(3);
  });

  it('drops a derived option once its last live listing sells, unless it is selected', () => {
    const live = [shoe({ brand: 'Nike', title: 'Nike Dunk Low' })];
    const sold = toFilterSourceRow({ title: 'Saucony Jazz', brand: 'Saucony', price: 90, status: 'sold', category: 'Sneakers' }, 1_700_000_000);
    expect(sold).toBeNull();
    const a = computeAvailability(live, { storefront: 'basketball', category: 'Sneakers' });
    expect(a.extras?.brands).toEqual([]);
    const opts = withExtras(['Jordan', 'Nike'], a, 'brands');
    expect(visibleOptions(opts, a.brands)).toEqual(['Nike']);
    expect(visibleOptions(opts, a.brands, ['Saucony'])).toEqual(['Nike', 'Saucony']);
  });

  it('falls back to the curated lists when availability is unavailable', () => {
    expect(withExtras(['Jordan', 'Nike'], null, 'brands')).toEqual(['Jordan', 'Nike']);
    expect(visibleOptions(withExtras(['Jordan', 'Nike'], undefined, 'brands'), undefined)).toEqual(['Jordan', 'Nike']);
  });

  it('derives models, sizes, card fields and players from the right listings only', () => {
    const rows = [
      shoe({ brand: 'Asics', model: 'gel-kayano 14', title: 'Asics Gel-Kayano 14', size: '16' }),
      shoe({ brand: 'Asics', model: 'Gel-Kayano 14', title: 'Asics Gel-Kayano 14 Cream', size: 'US 3.5' }),
      shoe({ brand: 'Nike', model: 'Nike', title: 'Nike thing', size: 'OS' }),
      card({ brand: 'Panini', manufacturer: 'leaf', player: 'ja morant', subCategory: 'Football Cards', gradingCompany: 'tag', title: 'Leaf Ja Morant' }),
      card({ manufacturer: 'Leaf', player: 'Ja Morant', gradingCompany: 'TAG', title: 'Leaf Ja Morant 2' }),
    ];
    const a = computeAvailability(rows, { storefront: 'basketball' });
    expect(a.extras?.models).toEqual(['Gel-Kayano 14']);
    expect(a.extras?.sizes).toEqual(['3.5', '16']);
    // A card's brand never becomes a sneaker brand option.
    expect(a.extras?.brands).toEqual([]);
    expect(a.extras?.manufacturers).toEqual(['Leaf']);
    expect(a.extras?.players).toEqual(['Ja Morant']);
    expect(a.extras?.subCategories).toEqual(['Football Cards']);
    expect(a.extras?.gradingCompanies).toEqual(['TAG']);
    expect(withExtras(['4', '10', '15'], a, 'sizes')).toEqual(['3.5', '4', '10', '15', '16']);
    expect(rows.filter((r) => modelOptionMatches(r, 'Gel-Kayano 14'))).toHaveLength(2);
    expect(rows.filter((r) => playerOptionMatches(r, 'Ja Morant'))).toHaveLength(2);
  });

  it('keeps coin and Pokémon values off the main site and the reverse', () => {
    const coin = toFilterSourceRow({ title: '2023 Kangaroo 1oz silver', brand: 'Perth Mint', price: 60, status: 'available', category: 'Coins', gradingCompany: 'NGC' }, 1_700_000_000)!;
    const main = computeAvailability([coin, shoe({ brand: 'Saucony' })], { storefront: 'basketball' });
    expect(coin.storefront).toBe('coins');
    expect(main.extras?.brands).toEqual(['Saucony']);
    expect(main.extras?.gradingCompanies).toEqual([]);
    const coins = computeAvailability([coin, shoe({ brand: 'Saucony' })], { storefront: 'coins' });
    expect(coins.extras?.brands).toEqual([]);
    expect(coins.extras?.gradingCompanies).toEqual(['NGC']);
  });
});
