import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, any>();
const commits: { ref: any; update: any }[][] = [];
let failCommitNo = -1;

vi.mock('server-only', () => ({}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'ts' } }));
vi.mock('@/lib/firebase/auth-admin', () => ({
  verifyIdToken: vi.fn(async (t: string) => { if (!t) throw new Error('bad'); return { uid: t }; }),
}));
vi.mock('@/lib/firebase/admin', () => {
  const doc = (id: string) => ({ id });
  return {
    auth: { getUser: vi.fn(async (uid: string) => ({ customClaims: uid === 'admin' ? { role: 'admin' } : {} })) },
    firestoreDb: {
      collection: () => ({ doc }),
      getAll: vi.fn(async (...refs: any[]) => refs.map((r) => ({ ref: r, exists: store.has(r.id), data: () => store.get(r.id) }))),
      batch: () => {
        const ops: { ref: any; update: any }[] = [];
        return {
          update: (ref: any, update: any) => { ops.push({ ref, update }); },
          commit: async () => {
            const n = commits.length;
            commits.push(ops);
            if (n === failCommitNo) throw new Error('quota');
            ops.forEach((o) => store.set(o.ref.id, { ...store.get(o.ref.id), ...o.update }));
          },
        };
      },
    },
  };
});

import { batchUpdateDraftsAction, discardDraftsAction } from './draft-batch';

const draft = (over: Record<string, any> = {}) => ({ sellerId: 'u1', category: 'Collector Cards', status: 'draft', isDraft: true, price: 5, ...over });

beforeEach(() => {
  store.clear();
  commits.length = 0;
  failCommitNo = -1;
});

describe('batchUpdateDraftsAction', () => {
  it('only edits drafts the caller owns, and reports every skip', async () => {
    store.set('mine', draft());
    store.set('theirs', draft({ sellerId: 'u2' }));
    store.set('live', draft({ status: 'available', isDraft: false }));
    const res = await batchUpdateDraftsAction(['mine', 'theirs', 'live', 'gone'], { price: 9, multiCardTier: 'bronze' }, 'u1');
    expect(res.done).toEqual(['mine']);
    expect(res.errors).toEqual({
      theirs: 'You do not own this listing.',
      live: 'Already published or no longer a draft.',
      gone: 'Draft not found.',
    });
    expect(store.get('mine')).toMatchObject({ price: 9, multiCardTier: 'bronze', multibuyEnabled: true, updatedAt: 'ts' });
    expect(store.get('theirs').price).toBe(5);
  });

  it('lets an admin edit any seller’s draft', async () => {
    store.set('d', draft({ sellerId: 'someone' }));
    const res = await batchUpdateDraftsAction(['d'], { isNegotiable: true }, 'admin');
    expect(res.done).toEqual(['d']);
    expect(store.get('d').isNegotiable).toBe(true);
  });

  it('rejects an invalid patch before touching anything', async () => {
    store.set('d', draft());
    await expect(batchUpdateDraftsAction(['d'], { price: -1 }, 'u1')).rejects.toThrow(/more than \$0/);
    await expect(batchUpdateDraftsAction([], { price: 1 }, 'u1')).rejects.toThrow(/Select drafts/);
    await expect(batchUpdateDraftsAction(['d'], { price: 1 }, '')).rejects.toThrow(/sign in/i);
    expect(commits).toHaveLength(0);
  });

  it('reports a per-draft problem without blocking the rest', async () => {
    store.set('cheap', draft({ price: 2 }));
    store.set('ok', draft({ price: 20 }));
    const res = await batchUpdateDraftsAction(['cheap', 'ok'], { isDutchAuction: true, dutchAuctionDropAmount: 1, dutchAuctionIntervalHours: 24, dutchAuctionFloorPrice: 5 }, 'u1');
    expect(res.done).toEqual(['ok']);
    expect(res.errors.cheap).toMatch(/below the listing price/);
  });

  it('writes in batches under the 500 limit and reports a failed batch instead of dropping it', async () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `d${i}`);
    ids.forEach((id) => store.set(id, draft()));
    failCommitNo = 1;
    const res = await batchUpdateDraftsAction(ids, { price: 7 }, 'u1');
    expect(commits.length).toBeGreaterThan(2);
    commits.forEach((c) => expect(c.length).toBeLessThanOrEqual(400));
    const failed = Object.keys(res.errors);
    expect(failed.length).toBe(commits[1].length);
    expect(res.errors[failed[0]]).toMatch(/Save failed: quota/);
    expect(res.done.length + failed.length).toBe(1000);
  });
});

describe('discardDraftsAction', () => {
  it('soft-deletes owned drafts only', async () => {
    store.set('mine', draft());
    store.set('live', draft({ status: 'available', isDraft: false }));
    const res = await discardDraftsAction(['mine', 'live'], 'u1');
    expect(res.done).toEqual(['mine']);
    expect(res.errors.live).toMatch(/no longer a draft/);
    expect(store.get('mine')).toMatchObject({ status: 'deleted', isDraft: false });
    expect(store.get('live').status).toBe('available');
  });
});
