import { describe, it, expect } from 'vitest';
import { checkQuickActionRecord, generateQuickActionToken, hashQuickActionToken, hashesEqual, isQuickAction, isWellFormedToken, QUICK_ACTION_TTL_MS } from './quick-action-tokens';

describe('quick-action tokens (H2)', () => {
  it('generates 32-byte base64url tokens that are unique', () => {
    const a = generateQuickActionToken();
    const b = generateQuickActionToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(isWellFormedToken(a)).toBe(true);
  });
  it('rejects malformed tokens (old Math.random tokens, junk)', () => {
    expect(isWellFormedToken('abc123')).toBe(false);
    expect(isWellFormedToken(Math.random().toString(36).substring(2, 15))).toBe(false);
    expect(isWellFormedToken(undefined)).toBe(false);
    expect(isWellFormedToken('a'.repeat(43) + '/')).toBe(false);
  });
  it('stores only a SHA-256 hash, deterministic and not the token', () => {
    const t = generateQuickActionToken();
    const h = hashQuickActionToken(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(hashQuickActionToken(t));
    expect(h).not.toContain(t);
    expect(hashesEqual(h, hashQuickActionToken(t))).toBe(true);
    expect(hashesEqual(h, hashQuickActionToken(generateQuickActionToken()))).toBe(false);
  });
  it('validates record expiry, one-time use, action and product', () => {
    const now = 1_000_000;
    const rec = { productId: 'p1', sellerId: 's1', actions: ['sold' as const], purpose: 'buyer-proof-of-sale' as const, expiresAtMs: now + QUICK_ACTION_TTL_MS };
    expect(checkQuickActionRecord(rec, 'sold', 'p1', now)).toEqual({ ok: true });
    expect(checkQuickActionRecord(null, 'sold', null, now)).toEqual({ ok: false, reason: 'not_found' });
    expect(checkQuickActionRecord({ ...rec, usedAtMs: now - 1 }, 'sold', null, now)).toEqual({ ok: false, reason: 'used' });
    expect(checkQuickActionRecord({ ...rec, expiresAtMs: now - 1 }, 'sold', null, now)).toEqual({ ok: false, reason: 'expired' });
    expect(checkQuickActionRecord(rec, 'available', null, now)).toEqual({ ok: false, reason: 'action_not_allowed' });
    expect(checkQuickActionRecord(rec, 'sold', 'p2', now)).toEqual({ ok: false, reason: 'product_mismatch' });
  });
  it('isQuickAction allow-list', () => {
    expect(isQuickAction('sold')).toBe(true);
    expect(isQuickAction('delete')).toBe(false);
  });
});
