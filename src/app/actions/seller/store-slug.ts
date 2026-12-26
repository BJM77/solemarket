'use server';

import { firestoreDb } from '@/lib/firebase/admin';
import { verifyIdToken } from '@/lib/firebase/auth-admin';

const RESERVED_SLUGS = new Set([
  'admin',
  'administrator',
  'benched',
  'support',
  'help',
  'sell',
  'seller',
  'sellers',
  'cards',
  'shoes',
  'sneakers',
  'browse',
  'checkout',
  'cart',
  'messages',
  'profile',
  'settings',
  'api',
  'auth',
  'sign-in',
  'sign-up',
  'login',
  'logout',
  'about',
  'contact',
  'terms',
  'privacy',
  'returns',
  'wtb',
  'multibuy',
  'perth',
  'drops',
]);

export async function claimStoreSlugAction(
  idToken: string,
  rawSlug: string
): Promise<{ success: boolean; slug?: string; error?: string }> {
  try {
    const decoded = await verifyIdToken(idToken);
    const uid = decoded.uid;

    const slug = String(rawSlug || '')
      .trim()
      .toLowerCase()
      .replace(/^@+/, '');

    if (!/^[a-z0-9-]{3,24}$/.test(slug)) {
      return {
        success: false,
        error: 'Handle must be 3–24 characters using lowercase letters, numbers, or hyphens.',
      };
    }

    if (slug.startsWith('-') || slug.endsWith('-') || slug.includes('--')) {
      return {
        success: false,
        error: 'Handle cannot start or end with a hyphen or contain consecutive hyphens.',
      };
    }

    if (RESERVED_SLUGS.has(slug)) {
      return { success: false, error: 'That handle is reserved. Please choose another.' };
    }

    const existing = await firestoreDb
      .collection('users')
      .where('storeSlug', '==', slug)
      .limit(2)
      .get();

    const takenByOther = existing.docs.some((d: any) => d.id !== uid);
    if (takenByOther) {
      return { success: false, error: 'That handle is already taken.' };
    }

    await firestoreDb.collection('users').doc(uid).set(
      {
        storeSlug: slug,
        updatedAt: new Date(),
      },
      { merge: true }
    );

    return { success: true, slug };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not save handle.' };
  }
}
