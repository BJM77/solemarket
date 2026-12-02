import { getProductUrl } from '@/lib/utils/url';
import { isBullionListing, isCoinListing } from '@/lib/coin-listings';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isCardCategory } from '@/lib/constants/marketplace';
import { coinsPublicUrl } from '@/lib/storefront-routing';
import { STOREFRONTS } from '@/config/storefronts';
import { isPlaceholderSellerName } from '@/lib/utils/seller-name';
import { isListingIndexable, listingSeoState } from '@/lib/seo/listing-status';
import { schemaBrand } from '@/lib/seo/listing-seo';

/** What Benched sells, in the words the AI feed, llms.txt and the homepage use. */
export const MARKETPLACE_SECTIONS = ['Sneakers', 'Basketball Cards', 'Pokémon & Trading Cards', 'Coins & Bullion'] as const;
export type MarketplaceSection = (typeof MARKETPLACE_SECTIONS)[number];

export const MARKETPLACE_DESCRIPTION =
  "Benched.au is Australia's peer-to-peer marketplace for sneakers, collector cards (basketball and Pokémon) and rare coins.";

/** Public seller fields the feed needs (from users/{sellerId}). */
export type FeedSeller = {
  storeName?: string | null;
  businessName?: string | null;
  displayName?: string | null;
  isVerified?: boolean | null;
} | null | undefined;

type ListingData = Record<string, any>;

export function feedSection(data: ListingData): MarketplaceSection {
  if (isCoinListing(data as any)) return 'Coins & Bullion';
  if (isPokemonListing(data as any)) return 'Pokémon & Trading Cards';
  if (isCardCategory(data.category)) return 'Basketball Cards';
  return 'Sneakers';
}

/** The listing's canonical URL (the same one its page declares in rel=canonical). */
export function feedListingUrl(id: string, data: ListingData): string {
  const title = String(data.title || '');
  if (isCoinListing(data as any)) {
    return coinsPublicUrl(getProductUrl({ id, title, category: 'Coins' }));
  }
  const path = getProductUrl({
    id,
    title,
    category: data.category,
    subCategory: data.subCategory,
    storefrontId: data.storefrontId,
    brand: data.brand,
    size: data.size != null ? String(data.size) : undefined,
  });
  const origin = isPokemonListing(data as any) && STOREFRONTS.pokemon.launched
    ? STOREFRONTS.pokemon.origin
    : STOREFRONTS.basketball.origin;
  return `${origin}${path}`;
}

/** Public seller name: store, business or display name from the seller record, else a real name on the listing. */
export function feedSellerName(seller: FeedSeller, listingSellerName?: unknown): string | null {
  for (const c of [seller?.storeName, seller?.businessName, seller?.displayName, typeof listingSellerName === 'string' ? listingSellerName : null]) {
    if (!isPlaceholderSellerName(c ?? null)) return String(c).trim();
  }
  return null;
}

/** Should the listing appear in the feed at all? Live, not a draft, priced above $0. */
export function includeInAiFeed(data: ListingData): boolean {
  return isListingIndexable(data as any);
}

export function buildAiFeedItem(id: string, data: ListingData, seller: FeedSeller) {
  const sellerName = feedSellerName(seller, data.sellerName);
  const brand = schemaBrand(data as any) || (String(data.brand || '').trim() || null);
  const availability = listingSeoState(data.status, typeof data.quantity === 'number' ? data.quantity : undefined).availability;
  return {
    id,
    name: String(data.title || ''),
    section: feedSection(data),
    category: String(data.category || ''),
    ...(brand ? { brand } : {}),
    ...(data.condition ? { condition: String(data.condition) } : {}),
    price_aud: Number(data.price),
    currency: 'AUD',
    availability: availability.replace('https://schema.org/', ''),
    ...(sellerName ? { seller_name: sellerName } : {}),
    // From the seller record; omitted when we couldn't read one.
    ...(seller ? { seller_verified: seller.isVerified === true } : {}),
    ...(Array.isArray(data.imageUrls) && data.imageUrls[0] ? { image_url: String(data.imageUrls[0]) } : {}),
    product_url: feedListingUrl(id, data),
    ...(isCoinListing(data as any) ? { coin_type: isBullionListing(data as any) ? 'bullion' : 'collectable' } : {}),
    purchase_options: ['PayID (paid directly to the seller)', 'Cash on pickup'],
  };
}
