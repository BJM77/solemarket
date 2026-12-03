/**
 * Google Merchant Center product feed (RSS 2.0 with the g: namespace), built from live listings.
 * Pure functions (unit tested); the Firestore read is in merchant-feed.server.ts.
 *
 * Free Listings need an item to be buyable now, so only live listings with a real price and at
 * least one photo go in. Nothing is made up: unknown makers are left out (not "Benched"), no
 * delivery estimate is given (we don't know transit times) and the shipping rate is the one the
 * checkout charges.
 */
import type { Product } from '@/lib/types';
import { isCoinListing, isBullionListing } from '@/lib/coin-listings';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isCardCategory } from '@/lib/constants/marketplace';
import { schemaBrand } from '@/lib/seo/listing-seo';
import { schemaItemCondition } from '@/lib/seo/item-condition';
import { hasListingPrice } from '@/lib/listings/listing-price';
import { currentListingPrice, shippingFeeFor } from '@/lib/seo/product-jsonld';
import { feedListingUrl } from '@/lib/seo/ai-feed';
import { DEFAULT_SHIPPING_SETTINGS, type ShippingSettings } from '@/lib/pricing';

type Listing = Record<string, any>;

/** Google product taxonomy ids (https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt). */
export const GOOGLE_CATEGORY = {
  shoes: '187', // Apparel & Accessories > Shoes
  tradingCards: '6997', // Arts & Entertainment > Hobbies & Creative Arts > Collectibles > Collectible Trading Cards
  collectibleCoins: '543606', // ... > Collectibles > Collectible Coins & Currency > Collectible Coins
  bullion: '7565', // Business & Industrial > Finance & Insurance > Bullion
} as const;

export type FeedKind = 'sneakers' | 'cards' | 'pokemon' | 'coins';

export function feedKind(p: Listing): FeedKind {
  if (isCoinListing(p as any)) return 'coins';
  if (isPokemonListing(p as any)) return 'pokemon';
  if (isCardCategory(p.category)) return 'cards';
  return 'sneakers';
}

export function googleCategoryFor(p: Listing): string {
  if (isCoinListing(p as any)) return isBullionListing(p as any) ? GOOGLE_CATEGORY.bullion : GOOGLE_CATEGORY.collectibleCoins;
  const kind = feedKind(p);
  return kind === 'sneakers' ? GOOGLE_CATEGORY.shoes : GOOGLE_CATEGORY.tradingCards;
}

/** Characters XML 1.0 forbids are dropped; the five markup characters are escaped. */
export function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c] as string));
}

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** Descriptions may contain stray HTML; titles are shown as typed. */
const stripTags = (v: unknown) => clean(String(v ?? '').replace(/<[^>]*>/g, ' '));

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** In the feed only if it can be bought now: live, not a draft, in stock, priced above $0, has a photo. */
export function includeInMerchantFeed(p: Listing, now: Date = new Date()): boolean {
  if (p.status !== 'available' || p.isDraft === true) return false;
  if (p.isPrivate === true || p.inCollection === true || p.isReverseBidding === true) return false;
  if (typeof p.quantity === 'number' && p.quantity <= 0) return false;
  if (!hasListingPrice(currentListingPrice(p as Partial<Product>, now))) return false;
  return Array.isArray(p.imageUrls) && p.imageUrls.some((u: unknown) => typeof u === 'string' && /^https?:\/\//.test(u));
}

export type MerchantItem = {
  id: string;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  additionalImageLinks: string[];
  availability: 'in_stock';
  price: string;
  condition: 'new' | 'used' | 'refurbished';
  brand: string | null;
  mpn: string | null;
  googleProductCategory: string;
  productType: string;
  size: string | null;
  color: string | null;
  shippingPrice: string;
};

const money = (n: number) => `${n.toFixed(2)} AUD`;

export function buildMerchantItem(id: string, p: Listing, shipping: ShippingSettings = DEFAULT_SHIPPING_SETTINGS, now: Date = new Date()): MerchantItem {
  const images = (p.imageUrls as unknown[]).filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
  const price = currentListingPrice(p as Partial<Product>, now);
  const cond = schemaItemCondition(p.condition);
  const title = clean(p.title) || 'Listing';
  const description = stripTags(p.seoDescription) || stripTags(p.description) || `${title} for sale on Benched Australia`;
  const brand = schemaBrand(p as Partial<Product>) || clean(p.brand) || clean(p.manufacturer) || null;
  const size = clean(p.size);
  const color = clean(p.colorway || p.color);
  const mpn = clean(p.styleCode);
  return {
    id,
    title: truncate(title, 150),
    description: truncate(description, 5000),
    link: feedListingUrl(id, p),
    imageLink: images[0],
    additionalImageLinks: images.slice(1, 11),
    availability: 'in_stock',
    price: money(price),
    condition: cond === 'https://schema.org/NewCondition' ? 'new' : cond === 'https://schema.org/RefurbishedCondition' ? 'refurbished' : 'used',
    brand,
    mpn: mpn || null,
    googleProductCategory: googleCategoryFor(p),
    productType: [clean(p.category), clean(p.subCategory)].filter(Boolean).join(' > '),
    size: size || null,
    color: color || null,
    shippingPrice: money(shippingFeeFor(price, shipping)),
  };
}

const tag = (name: string, value: string | null | undefined) =>
  value ? `      <g:${name}>${escapeXml(value)}</g:${name}>\n` : '';

export function merchantItemXml(it: MerchantItem): string {
  return (
    `    <item>\n` +
    tag('id', it.id) +
    tag('title', it.title) +
    tag('description', it.description) +
    tag('link', it.link) +
    tag('image_link', it.imageLink) +
    it.additionalImageLinks.map((u) => tag('additional_image_link', u)).join('') +
    tag('availability', it.availability) +
    tag('price', it.price) +
    tag('condition', it.condition) +
    tag('brand', it.brand) +
    tag('mpn', it.mpn) +
    // No GTIN exists for singles, slabs or used sneakers; say so rather than leave Merchant Center guessing.
    (it.brand && it.mpn ? '' : tag('identifier_exists', 'no')) +
    tag('google_product_category', it.googleProductCategory) +
    tag('product_type', it.productType) +
    tag('size', it.size) +
    tag('color', it.color) +
    `      <g:shipping>\n` +
    `        <g:country>AU</g:country>\n` +
    `        <g:service>Standard</g:service>\n` +
    `        <g:price>${escapeXml(it.shippingPrice)}</g:price>\n` +
    // Terms: sellers ship sold items within 3 business days.
    `        <g:min_handling_time>0</g:min_handling_time>\n` +
    `        <g:max_handling_time>3</g:max_handling_time>\n` +
    `      </g:shipping>\n` +
    `    </item>\n`
  );
}

export function buildMerchantFeedXml(
  listings: Array<{ id: string; data: Listing }>,
  opts: { siteUrl?: string; shipping?: ShippingSettings; now?: Date } = {}
): { xml: string; count: number } {
  const siteUrl = (opts.siteUrl || 'https://benched.au').replace(/\/$/, '');
  const now = opts.now ?? new Date();
  const items = listings
    .filter((l) => includeInMerchantFeed(l.data, now))
    .map((l) => merchantItemXml(buildMerchantItem(l.id, l.data, opts.shipping, now)));
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n` +
    `  <channel>\n` +
    `    <title>Benched Australia Marketplace Feed</title>\n` +
    `    <link>${escapeXml(siteUrl)}</link>\n` +
    `    <description>Live listings from Australian sellers on Benched: sneakers, collector cards and coins.</description>\n` +
    items.join('') +
    `  </channel>\n` +
    `</rss>\n`;
  return { xml, count: items.length };
}
