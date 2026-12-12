/**
 * Client-side visibility for the quick edit/delete icons on listing cards.
 * Public pages are CDN-cached, so these icons must never be rendered on the
 * server: call this only after auth has resolved in a client component.
 */
import { isCoinListing } from '@/lib/coin-listings';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';

export type OwnerActionsUser = {
  uid?: string | null;
  email?: string | null;
  role?: string | null;
} | null | undefined;

/** Admin or superadmin, from custom claims or the hard-coded super-admin lists. */
export function isListingAdmin(user: OwnerActionsUser): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'superadmin') return true;
  if (user.uid && SUPER_ADMIN_UIDS.includes(user.uid)) return true;
  if (user.email && SUPER_ADMIN_EMAILS.includes(user.email.toLowerCase())) return true;
  return false;
}

export function isListingOwner(user: OwnerActionsUser, sellerId?: string | null): boolean {
  return Boolean(user?.uid && sellerId && user.uid === sellerId);
}

/**
 * Whether the signed-in user should see edit/delete on a listing card.
 * Matches the seller dashboard: sold listings are view/republish only;
 * deleted listings have already been removed.
 */
export function canShowListingOwnerActions(opts: {
  authReady: boolean;
  user: OwnerActionsUser;
  sellerId?: string | null;
  status?: string | null;
}): boolean {
  if (!opts.authReady || !opts.user?.uid) return false;
  const status = opts.status || '';
  if (status === 'sold' || status === 'deleted') return false;
  return isListingOwner(opts.user, opts.sellerId) || isListingAdmin(opts.user);
}

export function getListingEditHref(product: {
  id: string;
  category?: unknown;
  subCategory?: unknown;
  storefrontId?: unknown;
}): string {
  if (isCoinListing(product)) return `/coins/sell?edit=${product.id}`;
  return `/sell/create?edit=${product.id}`;
}
