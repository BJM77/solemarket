import { describe, it, expect } from 'vitest';
import { stripPrivateFields, toPublicSellerProfile } from './private-fields';

describe('public seller projection (H1)', () => {
  const doc = {
    displayName: 'Ben', storeName: 'Benched', accountType: 'seller', phoneNumber: '0400 000 000', email: 'x@y.com',
    payId: 'x@y.com', streetAddress: '1 Hay St', abn: '123', postcode: '6000', isAdmin: true, bio: 'cards',
  };
  it('never returns phone, email, PayID, address, ABN or admin flags', () => {
    const p = toPublicSellerProfile('u1', doc);
    for (const k of ['phoneNumber', 'email', 'payId', 'streetAddress', 'abn', 'postcode', 'isAdmin']) expect(p).not.toHaveProperty(k);
    expect(JSON.stringify(p)).not.toContain('0400');
    expect(p.hasPhone).toBe(true);
    expect(p.displayName).toBe('Ben');
    expect(p.bio).toBe('cards');
  });
  it('buyers get no seller extras', () => {
    const p = toPublicSellerProfile('u2', { displayName: 'B', accountType: 'buyer', phoneNumber: '1' });
    expect(p).not.toHaveProperty('hasPhone');
    expect(p).not.toHaveProperty('bio');
  });
  it('stripPrivateFields removes contact fields and tokens from listings', () => {
    const out = stripPrivateFields({ title: 'Card', phoneNumber: '1', sellerEmail: 'a', quickActionToken: 't', price: 5 });
    expect(out).toEqual({ title: 'Card', price: 5 });
  });
});
