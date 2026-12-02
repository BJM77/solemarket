import { describe, it, expect } from 'vitest';
import {
  validateBatchPatch, describeBatchPatch, buildDraftUpdate, publishBlocker, splitPublishable,
  applyPatchToRow, chunk, uniqueIds, DEFAULT_MULTIBUY_STEPS,
} from './batch-edit';

const CONDS = ['Mint', 'Near Mint', 'Excellent', 'Good', 'Fair'];

describe('validateBatchPatch', () => {
  it('keeps only known fields and normalises values', () => {
    expect(validateBatchPatch({ price: '4.999', multiCardTier: 'none', isNegotiable: true, evil: 'x', sellerId: 'other' }))
      .toEqual({ price: 5, multiCardTier: null, isNegotiable: true });
  });
  it('rejects an empty patch, bad price, bad tier and unknown condition', () => {
    expect(() => validateBatchPatch({})).toThrow(/Nothing to change/);
    expect(() => validateBatchPatch({ junk: 1 })).toThrow(/Nothing to change/);
    expect(() => validateBatchPatch({ price: 0 })).toThrow(/more than \$0/);
    expect(() => validateBatchPatch({ price: 'abc' })).toThrow(/more than \$0/);
    expect(() => validateBatchPatch({ multiCardTier: 'platinum' })).toThrow(/Bronze, Silver, Gold/);
    expect(() => validateBatchPatch({ condition: 'Like new' }, CONDS)).toThrow(/from the list/);
    expect(() => validateBatchPatch({ isNegotiable: 'yes' })).toThrow(/Invalid value/);
  });
  it('requires price-drop settings and forbids mixing with reverse bidding', () => {
    expect(() => validateBatchPatch({ isDutchAuction: true })).toThrow(/drop amount/);
    expect(() => validateBatchPatch({ isDutchAuction: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 0 })).toThrow(/interval/);
    expect(() => validateBatchPatch({ isDutchAuction: true, isReverseBidding: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 24 })).toThrow(/not both/);
    expect(validateBatchPatch({ isDutchAuction: true, dutchAuctionDropAmount: '1', dutchAuctionIntervalHours: '12', dutchAuctionFloorPrice: '' }))
      .toEqual({ isDutchAuction: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 12, dutchAuctionFloorPrice: 0 });
    // Switching it off needs no settings.
    expect(validateBatchPatch({ isDutchAuction: false })).toEqual({ isDutchAuction: false });
  });
  it('trims brand and caps its length', () => {
    expect(validateBatchPatch({ brand: '  Panini   Prizm ' })).toEqual({ brand: 'Panini Prizm' });
    expect(() => validateBatchPatch({ brand: 'x'.repeat(61) })).toThrow(/Brand/);
  });
});

describe('describeBatchPatch', () => {
  it('lists each change in plain words', () => {
    const lines = describeBatchPatch({ price: 5, multiCardTier: 'bronze', isNegotiable: false, allowLocalPickup: true }, (t) => `${t}!`);
    expect(lines).toEqual(['Price → $5.00', 'Deal tier → bronze!', 'Make offer → off', 'Local pickup (Buy & Collect) → on']);
    expect(describeBatchPatch({ multiCardTier: null })).toEqual(['Deal tier → None (sell singly)']);
  });
});

describe('buildDraftUpdate', () => {
  it('sets a tier and turns multi-buy display on (cards only)', () => {
    expect(buildDraftUpdate({ multiCardTier: 'gold' }, {}, true)).toEqual({ multiCardTier: 'gold', multibuyEnabled: true });
    expect(() => buildDraftUpdate({ multiCardTier: 'gold' }, {}, false)).toThrow(/cards and coins/);
    // Clearing a tier is always allowed; keeps percent multi-buy only if steps exist.
    expect(buildDraftUpdate({ multiCardTier: null }, { multibuyEnabled: true, multibuyTiers: [{ minQuantity: 2, discountPercent: 5 }] }, false))
      .toEqual({ multiCardTier: null, multibuyEnabled: true });
    expect(buildDraftUpdate({ multiCardTier: null }, { multibuyEnabled: true }, true)).toEqual({ multiCardTier: null, multibuyEnabled: false });
  });
  it('multi-buy on adds default steps only when the listing has none', () => {
    expect(buildDraftUpdate({ multibuyEnabled: true }, {}, true)).toEqual({ multibuyEnabled: true, multibuyTiers: DEFAULT_MULTIBUY_STEPS });
    expect(buildDraftUpdate({ multibuyEnabled: true }, { multibuyTiers: [{ minQuantity: 3, discountPercent: 8 }] }, true)).toEqual({ multibuyEnabled: true });
  });
  it('multi-buy off clears steps but a tiered card stays on /multibuy', () => {
    expect(buildDraftUpdate({ multibuyEnabled: false }, { multiCardTier: 'silver' }, true)).toEqual({ multibuyTiers: [], multibuyEnabled: true });
    expect(buildDraftUpdate({ multibuyEnabled: false }, { multiCardTier: 'silver' }, false)).toEqual({ multibuyTiers: [], multibuyEnabled: false });
  });
  it('brand also fills manufacturer; offers and pickup pass through', () => {
    expect(buildDraftUpdate({ brand: 'Topps', isNegotiable: true, allowLocalPickup: false }, {}, true))
      .toEqual({ brand: 'Topps', manufacturer: 'Topps', isNegotiable: true, allowLocalPickup: false });
  });
  it('reverse bidding and price-drop auction switch each other off', () => {
    expect(buildDraftUpdate({ isReverseBidding: true }, { isDutchAuction: true }, true)).toEqual({ isReverseBidding: true, isDutchAuction: false });
    expect(buildDraftUpdate({ isDutchAuction: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 24, dutchAuctionFloorPrice: 2 }, { price: 10, isReverseBidding: true }, true))
      .toEqual({ isDutchAuction: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 24, dutchAuctionFloorPrice: 2, isReverseBidding: false });
  });
  it('rejects a price-drop floor at or above the price, per draft', () => {
    const p = { isDutchAuction: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 24, dutchAuctionFloorPrice: 10 };
    expect(() => buildDraftUpdate(p, { price: 10 }, true)).toThrow(/below the listing price/);
    expect(() => buildDraftUpdate(p, { price: 0 }, true)).toThrow(/Set a price/);
    expect(buildDraftUpdate({ ...p, price: 12 }, { price: 0 }, true)).toMatchObject({ price: 12, isDutchAuction: true });
    // A plain price change can't drop below an existing floor.
    expect(() => buildDraftUpdate({ price: 3 }, { price: 10, isDutchAuction: true, dutchAuctionFloorPrice: 4 }, true)).toThrow(/price-drop floor/);
  });
  it('never writes ownership or status fields', () => {
    const u = buildDraftUpdate(validateBatchPatch({ price: 9, sellerId: 'x', status: 'available', isDraft: false } as any), {}, true);
    expect(Object.keys(u)).toEqual(['price']);
  });
});

describe('publish checks', () => {
  it('explains why a draft is skipped', () => {
    expect(publishBlocker({ title: ' ', price: 5, imageCount: 1 })).toBe('No title');
    expect(publishBlocker({ title: 'A', price: 5, imageCount: 0 })).toBe('No photos');
    expect(publishBlocker({ title: 'A', price: 0, imageCount: 2 })).toBe('No price');
    expect(publishBlocker({ title: 'A', price: 0, imageCount: 2, isReverseBidding: true })).toBeNull();
    expect(publishBlocker({ title: 'A', price: 1, imageCount: 1 })).toBeNull();
  });
  it('splits ready and skipped rows', () => {
    const { ready, skipped } = splitPublishable([
      { id: 'a', title: 'Card A', price: 5, imageCount: 1 },
      { id: 'b', title: 'Card B', price: 0, imageCount: 1 },
      { id: 'c', title: '', price: 5, imageCount: 1 },
    ]);
    expect(ready.map((r) => r.id)).toEqual(['a']);
    expect(skipped).toEqual([{ id: 'b', title: 'Card B', reason: 'No price' }, { id: 'c', title: 'Untitled draft', reason: 'No title' }]);
  });
});

describe('helpers', () => {
  it('applies a patch to a row', () => {
    expect(applyPatchToRow({ id: 'a', price: 1, isDutchAuction: true }, { price: 5, isReverseBidding: true }))
      .toEqual({ id: 'a', price: 5, isReverseBidding: true, isDutchAuction: false });
  });
  it('chunks under the Firestore batch limit', () => {
    const ids = Array.from({ length: 1001 }, (_, i) => `d${i}`);
    const parts = chunk(ids, 400);
    expect(parts.map((p) => p.length)).toEqual([400, 400, 201]);
    expect(parts.flat()).toEqual(ids);
    expect(() => chunk(ids, 0)).toThrow();
  });
  it('dedupes ids and drops junk', () => {
    expect(uniqueIds(['a', 'a', '', 5, 'b/c', 'b'])).toEqual(['a', 'b']);
    expect(uniqueIds('a')).toEqual([]);
    expect(uniqueIds(Array.from({ length: 5 }, (_, i) => `x${i}`), 3)).toHaveLength(3);
  });
});
