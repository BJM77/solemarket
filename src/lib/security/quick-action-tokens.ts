import { createHash, randomBytes, timingSafeEqual } from 'crypto';

/**
 * One-time quick-action links (mark pending / sold / relist without signing in).
 * The raw token only ever lives in the link. Firestore stores its SHA-256 hash in the
 * server-only quick_action_tokens/{hash} collection, with an expiry and allowed actions.
 */
export type QuickAction = 'pending' | 'sold' | 'available';
export const QUICK_ACTIONS: readonly QuickAction[] = ['pending', 'sold', 'available'];
export const QUICK_ACTION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const QUICK_ACTION_COLLECTION = 'quick_action_tokens';

export function generateQuickActionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashQuickActionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Tokens are 43 base64url chars (32 bytes). Reject anything else before touching Firestore. */
export function isWellFormedToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function isQuickAction(v: unknown): v is QuickAction {
  return typeof v === 'string' && (QUICK_ACTIONS as readonly string[]).includes(v);
}

export interface QuickActionTokenRecord {
  productId: string;
  sellerId: string;
  actions: QuickAction[];
  purpose: 'seller-enquiry' | 'buyer-proof-of-sale';
  expiresAtMs: number;
  usedAtMs?: number | null;
}

export type TokenCheck = { ok: true } | { ok: false; reason: 'not_found' | 'expired' | 'used' | 'action_not_allowed' | 'product_mismatch' };

export function checkQuickActionRecord(
  rec: QuickActionTokenRecord | null | undefined,
  action: QuickAction,
  productId: string | null,
  nowMs = Date.now(),
): TokenCheck {
  if (!rec) return { ok: false, reason: 'not_found' };
  if (rec.usedAtMs) return { ok: false, reason: 'used' };
  if (!(rec.expiresAtMs > nowMs)) return { ok: false, reason: 'expired' };
  if (!rec.actions?.includes(action)) return { ok: false, reason: 'action_not_allowed' };
  if (productId && rec.productId !== productId) return { ok: false, reason: 'product_mismatch' };
  return { ok: true };
}

/** Constant-time compare of two hex hashes. */
export function hashesEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
