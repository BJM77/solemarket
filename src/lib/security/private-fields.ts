/**
 * Private contact / identity fields that must never be stored on public documents
 * (products are world-readable while available) or returned by public seller lookups.
 */
export const PRIVATE_CONTACT_FIELDS = [
  'phoneNumber', 'phone', 'mobile', 'sellerPhone', 'contactPhone', 'email', 'sellerEmail',
  'contactEmail', 'payId', 'payID', 'payIdName', 'streetAddress', 'address', 'postcode',
  'abn', 'bankAccount', 'bsb', 'quickActionToken',
] as const;

export function stripPrivateFields<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = { ...obj };
  for (const k of PRIVATE_CONTACT_FIELDS) delete out[k];
  return out as T;
}

/** Fields that are safe to show anyone about a seller. Everything else is dropped. */
export function toPublicSellerProfile(id: string, d: Record<string, any>) {
  const isSeller = d.accountType === 'seller' || ['seller', 'business', 'admin', 'superadmin'].includes(d.role) || d.canSell === true;
  const profile: Record<string, unknown> = {
    id,
    displayName: typeof d.displayName === 'string' ? d.displayName : '',
    storeName: typeof d.storeName === 'string' ? d.storeName : '',
    businessName: typeof d.businessName === 'string' ? d.businessName : '',
    photoURL: typeof d.photoURL === 'string' ? d.photoURL : '',
    shopSlug: typeof d.shopSlug === 'string' ? d.shopSlug : '',
    isVerified: d.isVerified === true,
    rating: typeof d.rating === 'number' ? d.rating : undefined,
    totalSales: typeof d.totalSales === 'number' ? d.totalSales : 0,
    payIdReady: d.payIdReady === true,
  };
  if (isSeller) {
    Object.assign(profile, {
      bio: typeof d.bio === 'string' ? d.bio : '',
      storeDescription: typeof d.storeDescription === 'string' ? d.storeDescription : '',
      bannerUrl: typeof d.bannerUrl === 'string' ? d.bannerUrl : '',
      // Only whether a phone exists. The number itself is released by revealSellerPhone (rate limited).
      hasPhone: typeof d.phoneNumber === 'string' && d.phoneNumber.trim().length > 0,
      createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : (typeof d.createdAt === 'string' ? d.createdAt : null),
    });
  }
  return profile;
}
