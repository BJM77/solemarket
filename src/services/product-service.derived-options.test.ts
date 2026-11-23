import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDocs = vi.hoisted(() => vi.fn());
const whereCalls = vi.hoisted(() => [] as unknown[][]);
const limitCalls = vi.hoisted(() => [] as unknown[]);

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/app/actions/search/text-search', () => ({ textSearchListings: vi.fn() }));
vi.mock('firebase/firestore', () => {
  const c = (..._a: unknown[]) => ({ type: 'x' });
  return {
    collection: c, query: c, or: (...a: unknown[]) => ({ type: 'or', a }), and: c, orderBy: c, startAfter: c, doc: c,
    where: (...a: unknown[]) => { whereCalls.push(a); return { type: 'where' }; },
    limit: (n: unknown) => { limitCalls.push(n); return { type: 'limit' }; },
    getDocs, getDoc: vi.fn(), getCountFromServer: vi.fn(), Timestamp: {},
  };
});

import { getProducts } from './product-service';

const listing = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: `Shoe ${id}`, price: 100, status: 'available', category: 'Sneakers', createdAt: { seconds: 100 }, ...extra,
});
const snap = (rows: Record<string, unknown>[]) => ({
  docs: rows.map((r) => ({ id: r.id, data: () => { const { id: _id, ...rest } = r; return rest; } })),
});
const fields = () => whereCalls.map((a) => a[0]);

beforeEach(() => {
  getDocs.mockReset();
  whereCalls.length = 0;
  limitCalls.length = 0;
});

describe('getProducts with options built from live listings', () => {
  it('matches a derived brand chip case-insensitively in memory (any spelling, title too)', async () => {
    getDocs.mockResolvedValue(snap([
      listing('a', { brand: 'saucony' }),
      listing('b', { brand: 'SAUCONY ' }),
      listing('c', { title: 'Saucony Shadow 6000' }),
      listing('d', { brand: 'Nike' }),
    ]));
    const r = await getProducts({ category: 'Sneakers', subCategory: 'Saucony', brand: 'Saucony' } as any);
    expect(r.products.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(fields()).not.toContain('brand');
    expect(fields()).not.toContain('subCategory');
    expect(limitCalls).toContain(500);
    expect(r.totalCount).toBe(3);
  });

  it('keeps the indexed Firestore query for curated brands', async () => {
    getDocs.mockResolvedValue(snap([listing('a', { brand: 'Nike' })]));
    await getProducts({ category: 'Sneakers', subCategory: 'Nike', brand: 'Nike' } as any);
    expect(fields()).toEqual(expect.arrayContaining(['brand', 'subCategory', 'keywords']));
    expect(limitCalls).not.toContain(500);
  });

  it('matches derived manufacturers and grading companies case-insensitively', async () => {
    getDocs.mockResolvedValue(snap([
      listing('a', { category: 'Collector Cards', manufacturer: 'leaf', gradingCompany: 'tag' }),
      listing('b', { category: 'Collector Cards', manufacturer: 'Leaf', gradingCompany: 'PSA' }),
      listing('c', { category: 'Collector Cards', manufacturer: 'Panini', gradingCompany: 'TAG' }),
    ]));
    const r = await getProducts({ category: 'Collector Cards', manufacturer: 'Leaf', gradingCompanies: ['TAG'] } as any);
    expect(r.products.map((p) => p.id)).toEqual(['a']);
    expect(fields()).not.toContain('manufacturer');
    expect(fields()).not.toContain('gradingCompany');
  });

  it('finds a player stored only in the player field', async () => {
    getDocs.mockResolvedValue(snap([
      listing('a', { category: 'Collector Cards', title: '2019 Prizm #249', player: 'Ja  Morant' }),
      listing('b', { category: 'Collector Cards', title: '2019 Prizm #1', player: 'Zion Williamson' }),
    ]));
    const r = await getProducts({ category: 'Collector Cards', player: 'Ja Morant' } as any);
    expect(r.products.map((p) => p.id)).toEqual(['a']);
  });
});
