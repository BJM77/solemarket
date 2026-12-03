import { describe, it, expect } from 'vitest';
import {
  appendValuePoint, buildCollectionTitle, buildValueQuery, collectionImagePath, collectionTotals, filterAndSortItems,
  friendlyCollectionError, identityToCollectionFields, isAllowedImageUrl, itemToListingFields, msUntilNextCheck,
  normaliseTags, parseStorageDownloadUrl, pickItemsForCheckAll, samcamToCollectionFields, sanitizeCollectionInput,
  sparklinePoints, statusFromListing, suggestedAskingPrice, valueTrend, MAX_HISTORY, ITEM_CHECK_MIN_MS,
  type CollectionItem, type ValuePoint,
} from './item';

const IMG = 'https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/products%2Fu1%2Fcollection%2Fa.webp?alt=media&token=t';
const pt = (date: string, mid: number | null, low = mid, high = mid): ValuePoint => ({ date, low, mid, high, source: 'price-check' });
const mk = (over: Partial<CollectionItem> = {}): CollectionItem => ({
  ...sanitizeCollectionInput({ title: 'Card', ...over }),
  id: 'i1', ownerId: 'u1', status: 'owned', listingId: null, lastValue: null, valueHistory: [], source: 'manual',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: null, ...over,
} as CollectionItem);

describe('sanitizeCollectionInput', () => {
  it('keeps known fields, trims, and drops unknown keys', () => {
    const f = sanitizeCollectionInput({ player: '  Wemby ', year: '2023', cardNumber: '#136', evil: 'x', quantity: '3', purchasePrice: '$12.345', purchaseDate: '2026-11-30', tags: 'Rookie, PC, rookie' } as any);
    expect(f.player).toBe('Wemby');
    expect(f.year).toBe(2023);
    expect(f.cardNumber).toBe('136');
    expect(f.quantity).toBe(3);
    expect(f.purchasePrice).toBe(12.35);
    expect(f.purchaseDate).toBe('2026-11-30');
    expect(f.tags).toEqual(['rookie', 'pc']);
    expect((f as any).evil).toBeUndefined();
  });
  it('rejects bad values', () => {
    const f = sanitizeCollectionInput({ year: '99999', quantity: '-2', purchasePrice: '-5', purchaseDate: 'tomorrow', frontImageUrl: 'javascript:alert(1)', backImageUrl: 'https://evil.example/x.jpg' });
    expect(f.year).toBeNull();
    expect(f.quantity).toBe(1);
    expect(f.purchasePrice).toBeNull();
    expect(f.purchaseDate).toBe('');
    expect(f.frontImageUrl).toBe('');
    expect(f.backImageUrl).toBe('');
  });
  it('accepts storage image URLs and clears the grade for raw cards', () => {
    const f = sanitizeCollectionInput({ frontImageUrl: IMG, gradingCompany: 'raw', grade: '10' });
    expect(f.frontImageUrl).toBe(IMG);
    expect(f.gradingCompany).toBe('Raw');
    expect(f.grade).toBe('');
    expect(sanitizeCollectionInput({ gradingCompany: 'psa', grade: '10' })).toMatchObject({ gradingCompany: 'PSA', grade: '10' });
  });
  it('builds a title when none is given', () => {
    expect(sanitizeCollectionInput({ year: 2023, brand: 'Panini', set: 'Panini Prizm', player: 'Victor Wembanyama', cardNumber: '136' }).title)
      .toBe('2023 Panini Prizm Victor Wembanyama #136');
    expect(sanitizeCollectionInput({}).title).toBe('Untitled card');
  });
});

describe('helpers', () => {
  it('buildCollectionTitle adds the slab grade', () => {
    expect(buildCollectionTitle({ player: 'Luka', gradingCompany: 'PSA', grade: '10' })).toBe('Luka PSA 10');
  });
  it('normaliseTags caps at 12', () => {
    expect(normaliseTags(Array.from({ length: 20 }, (_, i) => `t${i}`))).toHaveLength(12);
  });
  it('isAllowedImageUrl only accepts storage hosts', () => {
    expect(isAllowedImageUrl(IMG)).toBe(true);
    expect(isAllowedImageUrl('https://x.firebasestorage.app/a.jpg')).toBe(true);
    expect(isAllowedImageUrl('http://evil.com/a.jpg')).toBe(false);
    expect(isAllowedImageUrl(42)).toBe(false);
  });
  it('identityToCollectionFields maps the AI identity like Autofast drafts do', () => {
    const f = identityToCollectionFields({ name: 'Victor Wembanyama', year: '2023-24', brand: 'Panini', set: 'Prizm', cardNumber: '#136', variant: 'Silver', gradingCompany: 'psa', grade: '10' });
    expect(f).toMatchObject({ player: 'Victor Wembanyama', year: 2023, brand: 'Panini', set: 'Prizm', cardNumber: '136', parallel: 'Silver', gradingCompany: 'PSA', grade: '10' });
    expect(f.title).toContain('Wembanyama');
    expect(identityToCollectionFields(null)).toEqual({});
  });
  it('samcamToCollectionFields keeps front and back in order', () => {
    const f = samcamToCollectionFields({ cardName: 'Pikachu', frontUrl: 'F', backUrl: 'B' });
    expect(f.frontImageUrl).toBe('F');
    expect(f.backImageUrl).toBe('B');
  });
  it('buildValueQuery adds the card number when missing', () => {
    expect(buildValueQuery({ title: 'Wemby Prizm', cardNumber: '136' })).toBe('Wemby Prizm #136');
    expect(buildValueQuery({ title: 'Wemby Prizm #136', cardNumber: '136' })).toBe('Wemby Prizm #136');
  });
  it('parseStorageDownloadUrl and collectionImagePath', () => {
    expect(parseStorageDownloadUrl('https://firebasestorage.googleapis.com/v0/b/bkt/o/raw%2Fcard_1_front.jpg?alt=media')).toEqual({ bucket: 'bkt', path: 'raw/card_1_front.jpg' });
    expect(parseStorageDownloadUrl('https://example.com/x')).toBeNull();
    expect(parseStorageDownloadUrl('https://firebasestorage.googleapis.com/v0/b/bkt/o/..%2Fx')).toBeNull();
    expect(collectionImagePath('u/1', 'i.1', 'back', 5)).toBe('products/u1/collection/i1-5-back.jpg');
  });
  it('friendlyCollectionError explains permission errors plainly', () => {
    expect(friendlyCollectionError({ code: 7, message: '7 PERMISSION_DENIED: Missing or insufficient permissions.' })).toMatch(/not switched on/);
    expect(friendlyCollectionError(new Error('Unauthorized: please sign in.'))).toMatch(/sign in/);
    expect(friendlyCollectionError(new Error('Card not found.'))).toBe('Card not found.');
  });
});

describe('value history', () => {
  it('appends in date order and caps the length', () => {
    let h: ValuePoint[] = [];
    for (let i = 0; i < MAX_HISTORY + 5; i++) h = appendValuePoint(h, pt(new Date(2026, 0, 1 + i).toISOString(), i + 1));
    expect(h).toHaveLength(MAX_HISTORY);
    expect(h[h.length - 1].mid).toBe(MAX_HISTORY + 5);
    expect(appendValuePoint([pt('2026-02-01', 2)], pt('2026-01-01', 1)).map((p) => p.mid)).toEqual([1, 2]);
  });
  it('valueTrend compares the last two valued checks', () => {
    expect(valueTrend([pt('a', 10)])).toBeNull();
    expect(valueTrend([pt('a', 10), pt('b', null), pt('c', 12)])).toEqual({ direction: 'up', pct: 20 });
    expect(valueTrend([pt('a', 10), pt('b', 8)])).toEqual({ direction: 'down', pct: -20 });
    expect(valueTrend([pt('a', 100), pt('b', 101)])?.direction).toBe('flat');
  });
  it('sparklinePoints skips empty checks', () => {
    expect(sparklinePoints([pt('a', 1), pt('b', null), pt('c', 3)])).toEqual([1, 3]);
  });
});

describe('totals, filtering and sorting', () => {
  const items = [
    mk({ id: 'a', title: 'Wembanyama Prizm', player: 'Victor Wembanyama', lastValue: pt('x', 100), quantity: 2, purchasePrice: 40, createdAt: '2026-12-01T00:00:00Z', tags: ['rookie'] }),
    mk({ id: 'b', title: 'Pikachu Base', subCategory: 'Pokémon', lastValue: pt('x', 5), status: 'for-sale', createdAt: '2026-12-02T00:00:00Z', year: 1999 }),
    mk({ id: 'c', title: 'Sold Jordan', lastValue: pt('x', 1000), status: 'sold', createdAt: '2026-11-01T00:00:00Z' }),
    mk({ id: 'd', title: 'Unvalued', createdAt: '2026-10-01T00:00:00Z' }),
  ];
  it('collectionTotals ignores sold cards and multiplies by quantity', () => {
    expect(collectionTotals(items)).toEqual({ count: 3, cards: 4, estimatedValue: 205, costBasis: 80, valued: 2 });
  });
  it('filters by search words, status, category and tag', () => {
    expect(filterAndSortItems(items, { q: 'victor prizm' }).map((i) => i.id)).toEqual(['a']);
    expect(filterAndSortItems(items, { status: 'for-sale' }).map((i) => i.id)).toEqual(['b']);
    expect(filterAndSortItems(items, { category: 'Pokémon' }).map((i) => i.id)).toEqual(['b']);
    expect(filterAndSortItems(items, { tag: 'rookie' }).map((i) => i.id)).toEqual(['a']);
  });
  it('sorts', () => {
    expect(filterAndSortItems(items).map((i) => i.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(filterAndSortItems(items, { sort: 'value-desc' }).map((i) => i.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(filterAndSortItems(items, { sort: 'oldest' })[0].id).toBe('d');
    expect(filterAndSortItems(items, { sort: 'name' })[0].id).toBe('b');
  });
});

describe('throttles', () => {
  const now = Date.parse('2026-12-04T00:00:00Z');
  it('msUntilNextCheck enforces the per-card gap', () => {
    expect(msUntilNextCheck(null, now)).toBe(0);
    expect(msUntilNextCheck(pt(new Date(now - 60_000).toISOString(), 1), now)).toBe(ITEM_CHECK_MIN_MS - 60_000);
    expect(msUntilNextCheck(pt(new Date(now - ITEM_CHECK_MIN_MS - 1).toISOString(), 1), now)).toBe(0);
  });
  it('pickItemsForCheckAll skips sold and recently checked cards, oldest first, capped', () => {
    const list = [
      mk({ id: 'recent', lastValue: pt(new Date(now - 3600_000).toISOString(), 1) }),
      mk({ id: 'old', lastValue: pt(new Date(now - 7 * 3600_000).toISOString(), 1) }),
      mk({ id: 'never' }),
      mk({ id: 'sold', status: 'sold' }),
    ];
    expect(pickItemsForCheckAll(list, now).map((i) => i.id)).toEqual(['never', 'old']);
    expect(pickItemsForCheckAll(list, now, 1)).toHaveLength(1);
  });
});

describe('mark for sale / sold sync', () => {
  it('suggestedAskingPrice rounds the mid value', () => {
    expect(suggestedAskingPrice({ lastValue: null })).toBe(0);
    expect(suggestedAskingPrice({ lastValue: pt('x', 4.3) })).toBe(4.5);
    expect(suggestedAskingPrice({ lastValue: pt('x', 23.6) })).toBe(24);
  });
  it('itemToListingFields copies the card with front then back photos', () => {
    const f = itemToListingFields(mk({ id: 'z', title: 'Luka PSA 10', player: 'Luka', gradingCompany: 'PSA', grade: '10', frontImageUrl: 'F', backImageUrl: 'B', set: 'Prizm', lastValue: pt('x', 50), tags: ['pc'] }));
    expect(f.imageUrls).toEqual(['F', 'B']);
    expect(f).toMatchObject({ title: 'Luka PSA 10', price: 50, condition: 'PSA 10', gradingCompany: 'PSA', grade: '10', model: 'Prizm', player: 'Luka', collectionItemId: 'z', quantity: 1 });
    expect(f.keywords).toContain('pc');
    const raw = itemToListingFields(mk({ condition: 'Near Mint' }));
    expect(raw).toMatchObject({ gradingCompany: 'Raw', condition: 'Near Mint', price: 0 });
    expect(raw.grade).toBeUndefined();
  });
  it('statusFromListing follows the linked listing', () => {
    expect(statusFromListing('for-sale', { status: 'sold' })).toEqual({ status: 'sold', unlink: false });
    expect(statusFromListing('for-sale', { status: 'available' })).toEqual({ status: 'for-sale', unlink: false });
    expect(statusFromListing('for-sale', null)).toEqual({ status: 'owned', unlink: true });
    expect(statusFromListing('for-sale', { status: 'deleted' })).toEqual({ status: 'owned', unlink: true });
    expect(statusFromListing('for-sale', undefined)).toEqual({ status: 'for-sale', unlink: false });
    expect(statusFromListing('owned', { status: 'sold' })).toEqual({ status: 'owned', unlink: false });
  });
});
