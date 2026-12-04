import { describe, it, expect } from 'vitest';
import { isSellerAreaProtected } from './protected-routes';

describe('isSellerAreaProtected', () => {
    it('keeps seller tools behind sign-in', () => {
        for (const p of ['/sell/create', '/pokemon/sell', '/pokemon/sell/', '/coins/sell', '/sell/payouts', '/seller/dashboard', '/seller/dashboard/', '/seller/agreement', '/seller/bundles', '/seller/onboarding', '/seller/analytics', '/seller/price-check', '/seller']) {
            expect(isSellerAreaProtected(p)).toBe(true);
        }
    });
    it('keeps My Collection behind sign-in', () => {
        for (const p of ['/collection', '/collection/', '/collection/add', '/collection/abc123', '/collection/sets', '/collection/sets/2023-24-panini-prizm']) {
            expect(isSellerAreaProtected(p)).toBe(true);
        }
        expect(isSellerAreaProtected('/collections')).toBe(false);
    });
    it('keeps My Wants behind sign-in', () => {
        for (const p of ['/wants', '/wants/']) expect(isSellerAreaProtected(p)).toBe(true);
        expect(isSellerAreaProtected('/wantsx')).toBe(false);
    });
    it('leaves buyer-facing pages public', () => {
        for (const p of ['/sell', '/sell/', '/sellers', '/seller/abc123XYZ', '/seller/abc123XYZ/', '/shoes', '/cards/x/y']) {
            expect(isSellerAreaProtected(p)).toBe(false);
        }
    });
});
