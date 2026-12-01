import { safeDate } from '@/lib/utils/serialization';

/**
 * When a listing's legacy "contact the seller" hold (`holdExpiresAt`) ends, or undefined.
 *
 * The field arrives in different shapes: a Firestore Timestamp from the live client
 * subscription, but a plain `{ seconds, nanoseconds }` object in the server-rendered
 * `initialProduct` (Timestamps can't cross to client components). Calling `.toDate()` on the
 * plain object threw during server rendering and turned the listing page into a 500, so
 * every shape goes through safeDate instead.
 */
export function contactHoldEndsAt(product: unknown): Date | undefined {
    if (!product || typeof product !== 'object') return undefined;
    return safeDate((product as { holdExpiresAt?: unknown }).holdExpiresAt);
}

/** True while someone other than `uid` holds the listing through a contact hold. */
export function isContactHeldByOther(
    product: unknown,
    uid: string | null | undefined,
    now: Date = new Date(),
): boolean {
    const endsAt = contactHoldEndsAt(product);
    if (!endsAt || endsAt <= now) return false;
    return (product as { heldBy?: unknown }).heldBy !== uid;
}
