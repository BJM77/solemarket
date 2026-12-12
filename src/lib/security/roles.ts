/**
 * Role derivation for Firebase custom claims.
 *
 * Custom claims drive Firestore/Storage rules and every server-side admin check, so they
 * must only ever come from server-controlled sources:
 *  - superadmin: ONLY the SUPER_ADMIN_EMAILS / SUPER_ADMIN_UIDS environment allow-lists.
 *  - admin: ONLY a claim that a super admin already granted (admin-users actions set both the
 *    claim and users.role = 'admin'); both must agree. Firestore booleans such as isAdmin /
 *    isSuperAdmin are never trusted because they were historically client-writable.
 *  - seller / buyer: from the profile, which clients can only set to buyer/seller.
 */
export type DerivedRole = 'superadmin' | 'admin' | 'business' | 'seller' | 'buyer';

export interface RoleInputs {
  uid: string;
  email?: string | null;
  emailVerified?: boolean;
  /** The role claim currently on the token (set earlier by the Admin SDK). */
  currentClaimRole?: unknown;
  /** users/{uid} document data, if any. */
  profile?: Record<string, unknown> | null;
  superAdminEmails: readonly string[];
  superAdminUids: readonly string[];
}

export function isEnvSuperAdmin(
  uid: string,
  email: string | null | undefined,
  superAdminEmails: readonly string[],
  superAdminUids: readonly string[],
  emailVerified?: boolean,
): boolean {
  if (uid && superAdminUids.includes(uid)) return true;
  if (!email) return false;
  // An unverified email (e.g. a password sign-up typed with a super admin's address) never counts.
  if (emailVerified === false) return false;
  const e = email.trim().toLowerCase();
  return superAdminEmails.some((x) => x.trim().toLowerCase() === e);
}

export function deriveRole(input: RoleInputs): DerivedRole {
  const { uid, email, currentClaimRole, profile, superAdminEmails, superAdminUids } = input;
  if (isEnvSuperAdmin(uid, email, superAdminEmails, superAdminUids, input.emailVerified)) return 'superadmin';

  const profileRole = typeof profile?.role === 'string' ? (profile.role as string) : undefined;
  // Admin only when a super admin granted it: the claim and the profile role must both say admin.
  if (currentClaimRole === 'admin' && profileRole === 'admin') return 'admin';

  if (profileRole === 'business') return 'business';
  if (profile?.canSell === true || profile?.accountType === 'seller' || profileRole === 'seller') return 'seller';
  return 'buyer';
}

/** Profile fields only the server (Admin SDK) may set. Clients writing these are escalation attempts. */
export const PRIVILEGED_USER_FIELDS = [
  'role', 'isAdmin', 'isSuperAdmin', 'admin', 'superadmin', 'permissions', 'canSell', 'verified',
  'isVerified', 'verificationStatus', 'sellerStatus', 'listingLimit', 'payIdReady', 'abn',
  'gstRegistered', 'abnPromptedAt', 'abnBusinessName', 'isBanned', 'onStop', 'stopReason',
  'isFounder', 'feeDiscount', 'feeDiscountExpiresAt', 'rating', 'totalSales', 'warnings',
] as const;

/** Self-service roles a user may pick for themselves. */
export function safeSelfAccountType(v: unknown): 'buyer' | 'seller' | null {
  return v === 'buyer' || v === 'seller' ? v : null;
}
