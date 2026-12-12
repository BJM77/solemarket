'use server';

import { firestoreDb } from '@/lib/firebase/admin';
import type { UserProfile } from '@/lib/types';
import { toPublicSellerProfile } from '@/lib/security/private-fields';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import { clientIp, memoryRateLimit } from '@/lib/rate-limit-guard';
import { guardAction } from '@/lib/security/server';
import { readContactPhone } from '@/lib/security/private-contacts-server';

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && !id.includes('/');
}

/**
 * Public, display-safe seller info for product and seller pages.
 * Read with the Admin SDK so visitors never touch the private users/{uid} doc from the
 * browser. Never returns phone, email, PayID, address, ABN or other private fields;
 * only `hasPhone`. The number itself comes from revealSellerPhone (rate limited).
 */
export async function getPublicSellerInfo(sellerId: string): Promise<UserProfile | null> {
  if (!validId(sellerId)) return null;
  try {
    const snap = await firestoreDb.collection('users').doc(sellerId).get();
    if (!snap.exists) return null;
    return toPublicSellerProfile(snap.id, snap.data() || {}) as unknown as UserProfile;
  } catch (error) {
    console.error('getPublicSellerInfo failed:', error);
    return null;
  }
}

/** Per-hour caps for "Show phone number" on seller pages. */
const PHONE_REVEAL_LIMITS = { signedInPerHour: 20, anonymousPerHour: 5, globalPerMinute: 60 } as const;

/**
 * Release a seller's phone number to one visitor. Low volume by design so phone numbers
 * can't be harvested in bulk: signed-in 20/hour, signed-out 5/hour per IP, 60/minute site-wide.
 */
export async function revealSellerPhone(sellerId: string, idToken?: string | null): Promise<{ phoneNumber: string | null; error?: string }> {
  if (!validId(sellerId)) return { phoneNumber: null, error: 'Invalid seller.' };
  let who = 'ip:' + (await clientIp());
  let limit: number = PHONE_REVEAL_LIMITS.anonymousPerHour;
  if (idToken) {
    const decoded = await verifyIdToken(idToken).catch(() => null);
    if (decoded?.uid) { who = 'uid:' + decoded.uid; limit = PHONE_REVEAL_LIMITS.signedInPerHour; }
  }
  // Private contacts zone: lockdown circuit breaker + low-volume transfer limits.
  const zone = await guardAction('private_contacts', who.startsWith('ip:') ? who.slice(3) : await clientIp(), who.startsWith('uid:') ? who.slice(4) : null, 'revealSellerPhone');
  if (!zone.ok) return { phoneNumber: null, error: zone.status === 503 ? 'Phone numbers are temporarily unavailable.' : 'Too many requests. Please try again later.' };
  if (!memoryRateLimit('phone-reveal:global', PHONE_REVEAL_LIMITS.globalPerMinute, 60_000) ||
      !memoryRateLimit('phone-reveal:' + who, limit, 3_600_000)) {
    return { phoneNumber: null, error: 'Too many requests. Please try again later.' };
  }
  try {
    const snap = await firestoreDb.collection('users').doc(sellerId).get();
    const d = snap.data() || {};
    const isSeller = d.accountType === 'seller' || ['seller', 'business', 'admin', 'superadmin'].includes(d.role) || d.canSell === true;
    if (!snap.exists || !isSeller) return { phoneNumber: null };
    const phone = await readContactPhone(sellerId);
    return { phoneNumber: phone || null };
  } catch (error) {
    console.error('revealSellerPhone failed:', error);
    return { phoneNumber: null, error: 'Could not load the phone number.' };
  }
}
