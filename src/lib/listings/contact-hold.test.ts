import { describe, expect, it } from 'vitest';
import { contactHoldEndsAt, isContactHeldByOther } from './contact-hold';

const now = new Date('2026-12-01T12:00:00Z');
const future = new Date('2026-12-01T12:30:00Z');
const past = new Date('2026-11-20T01:14:11Z');

describe('contactHoldEndsAt', () => {
    it('reads the serialized { seconds, nanoseconds } shape from server rendering', () => {
        const p = { holdExpiresAt: { seconds: Math.floor(past.getTime() / 1000), nanoseconds: 0 } };
        expect(contactHoldEndsAt(p)?.getTime()).toBe(past.getTime());
    });

    it('reads a Firestore Timestamp-like value from the client subscription', () => {
        expect(contactHoldEndsAt({ holdExpiresAt: { toDate: () => future } })).toEqual(future);
    });

    it('reads ISO strings and millisecond numbers', () => {
        expect(contactHoldEndsAt({ holdExpiresAt: future.toISOString() })).toEqual(future);
        expect(contactHoldEndsAt({ holdExpiresAt: future.getTime() })).toEqual(future);
    });

    it('returns undefined for missing or junk values instead of throwing', () => {
        expect(contactHoldEndsAt(null)).toBeUndefined();
        expect(contactHoldEndsAt({})).toBeUndefined();
        expect(contactHoldEndsAt({ holdExpiresAt: null })).toBeUndefined();
        expect(contactHoldEndsAt({ holdExpiresAt: 'not a date' })).toBeUndefined();
        expect(contactHoldEndsAt({ holdExpiresAt: {} })).toBeUndefined();
    });
});

describe('isContactHeldByOther', () => {
    const held = (endsAt: Date, heldBy = 'buyer-1') => ({
        heldBy,
        holdExpiresAt: { seconds: Math.floor(endsAt.getTime() / 1000), nanoseconds: 0 },
    });

    it('is false once the hold has expired (the listing that 500ed)', () => {
        expect(isContactHeldByOther(held(past), undefined, now)).toBe(false);
    });

    it('is true for an active hold by someone else, including signed-out visitors', () => {
        expect(isContactHeldByOther(held(future), undefined, now)).toBe(true);
        expect(isContactHeldByOther(held(future), 'someone-else', now)).toBe(true);
    });

    it('is false for the buyer who holds it', () => {
        expect(isContactHeldByOther(held(future, 'buyer-1'), 'buyer-1', now)).toBe(false);
    });

    it('is false with no hold', () => {
        expect(isContactHeldByOther({}, undefined, now)).toBe(false);
    });
});
