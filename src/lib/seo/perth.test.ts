import { describe, it, expect } from 'vitest';
import { perthPickupListings, PERTH_DESCRIPTION, PERTH_TITLE } from './perth';

const base = { status: 'available', isDraft: false, price: 20, quantity: 1 };
const p = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, category: 'Collector Cards', ...base, ...extra }) as any;

describe('perthPickupListings', () => {
  it('keeps live main-site listings unless the seller turned pickup off, newest first', () => {
    const out = perthPickupListings([
      p('old', { createdAt: { seconds: 100 } }),
      p('new', { createdAt: { seconds: 300 }, allowLocalPickup: true }),
      p('no-pickup', { createdAt: { seconds: 400 }, allowLocalPickup: false }),
      p('coin', { category: 'Coins', createdAt: { seconds: 500 } }),
      p('sold', { status: 'sold', createdAt: { seconds: 600 } }),
      p('free', { price: 0, createdAt: { seconds: 700 } }),
      p('shoe', { category: 'Sneakers', createdAt: { seconds: 200 } }),
    ]);
    expect(out.map((x) => x.id)).toEqual(['new', 'shoe', 'old']);
  });

  it('respects the limit', () => {
    expect(perthPickupListings(Array.from({ length: 30 }, (_, i) => p(`x${i}`)), 5)).toHaveLength(5);
  });

  it('has a title and description that fit search results', () => {
    expect(PERTH_TITLE.length + ' | Benched'.length).toBeLessThanOrEqual(65);
    expect(PERTH_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });
});
