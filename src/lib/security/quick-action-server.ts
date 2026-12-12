import 'server-only';
import { firestoreDb } from '@/lib/firebase/admin';
import {
  QUICK_ACTION_COLLECTION, QUICK_ACTION_TTL_MS, generateQuickActionToken, hashQuickActionToken,
  type QuickAction, type QuickActionTokenRecord,
} from './quick-action-tokens';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://benched.au';

/** Issue a one-time link token. Returns the raw token (never stored). */
export async function issueQuickActionToken(
  productId: string, sellerId: string, actions: QuickAction[], purpose: QuickActionTokenRecord['purpose'],
): Promise<string> {
  const token = generateQuickActionToken();
  const rec: QuickActionTokenRecord = { productId, sellerId, actions, purpose, expiresAtMs: Date.now() + QUICK_ACTION_TTL_MS, usedAtMs: null };
  await firestoreDb.collection(QUICK_ACTION_COLLECTION).doc(hashQuickActionToken(token)).set({ ...rec, createdAt: new Date() });
  return token;
}

export function quickActionUrl(token: string, action: QuickAction): string {
  return `${BASE_URL}/api/seller/quick-action?token=${encodeURIComponent(token)}&action=${action}`;
}
