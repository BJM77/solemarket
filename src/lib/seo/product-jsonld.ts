/**
 * Pure builders for the schema.org JSON-LD on listing pages (unit tested).
 *
 * Everything here comes from data the site really has: the listing's own fields, the
 * shipping settings the checkout charges (flat freight, free over a threshold), the
 * "ship within 3 business days" rule in the terms, and the returns wording in /terms.
 * Nothing is invented: no transit times (we don't know them), no return window
 * (the terms say sales are final unless the item is not as described) and no ratings
 * unless a published verified-purchase review exists for the listing.
 */
import type { Product } from '@/lib/types';
import { getProductUrl } from '@/lib/utils/url';
import { listingSeoState } from '@/lib/seo/listing-status';
import { schemaItemCondition } from '@/lib/seo/item-condition';
import { schemaBrand, type SchemaSeller } from '@/lib/seo/listing-seo';
import { hasListingPrice } from '@/lib/listings/listing-price';
import { unitPriceFor } from '@/lib/order-pricing';
import { calculateShipping, DEFAULT_SHIPPING_SETTINGS, type ShippingSettings } from '@/lib/pricing';

export const SITE_ORIGIN = 'https://benched.au';

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Firestore Timestamp (any serialised shape), Date, ms number or ISO string -> Date, else null. */
export function toDateLoose(v: any): Date | null {
  if (v === null || v === undefined || v === '') return null;
  let d: Date | null = null;
  if (v instanceof Date) d = v;
  else if (typeof v?.toDate === 'function') d = v.toDate();
  else if (typeof v?.seconds === 'number') d = new Date(v.seconds * 1000);
  else if (typeof v?._seconds === 'number') d = new Date(v._seconds * 1000);
  else if (typeof v === 'number') d = new Date(v);
  else if (typeof v === 'string') d = new Date(v);
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** The price a buyer pays right now: the same rule the checkout uses (a price-drop auction drops over time). */
export function currentListingPrice(product: Partial<Product>, now: Date = new Date()): number {
  return Number(unitPriceFor(product as Product, now));
}

/** YYYY-MM-DD the offer stops being valid: only a live timed auction has a real end date. */
export function offerValidUntil(product: Partial<Product>, now: Date = new Date()): string | undefined {
  if (product.isAuction && !product.isUntimed) {
    const end = toDateLoose(product.auctionEndTime);
    if (end && end.getTime() > now.getTime()) return end.toISOString().slice(0, 10);
  }
  return undefined;
}

/** Shipping fee for a single-item order, same rule the checkout uses. */
export function shippingFeeFor(price: number, settings: ShippingSettings = DEFAULT_SHIPPING_SETTINGS): number {
  return calculateShipping(price, 'shipping', settings);
}

/** Flat Australia-wide shipping, free once the item total reaches the free-shipping threshold. */
export function buildOfferShippingDetails(price: number, settings: ShippingSettings = DEFAULT_SHIPPING_SETTINGS) {
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: Number(shippingFeeFor(price, settings).toFixed(2)),
      currency: 'AUD',
    },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'AU' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      // Terms: sellers ship sold items within 3 business days. Transit time is unknown, so it's omitted.
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 3, unitCode: 'DAY' },
    },
  };
}

/**
 * What /terms (section 5) really says: all sales are final unless the item is damaged or not as
 * described (a refund can be requested within 3 days of delivery), and Australian Consumer Law
 * guarantees apply. There is no change-of-mind return window, so this is "returns not permitted"
 * and links to the terms for the details.
 */
export function buildReturnPolicy(siteUrl: string = SITE_ORIGIN) {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'AU',
    returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
    merchantReturnLink: `${siteUrl}/returns`,
  };
}

export type SchemaReview = { rating: number; comment?: string; buyerName?: string; createdAt?: any };

/** Reviewer name as a first name plus initial, so no full names go into markup. */
export function reviewerDisplayName(name?: string): string {
  const parts = clean(name).split(' ').filter(Boolean);
  if (!parts.length) return 'Verified buyer';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/** aggregateRating + review for real published reviews only; returns {} when there are none. */
export function buildReviewJsonLd(reviews: SchemaReview[] | null | undefined) {
  const valid = (reviews || []).filter((r) => Number.isFinite(r?.rating) && r.rating >= 1 && r.rating <= 5);
  if (!valid.length) return {};
  const avg = valid.reduce((s, r) => s + r.rating, 0) / valid.length;
  return {
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: Number(avg.toFixed(1)),
      reviewCount: valid.length,
      bestRating: 5,
      worstRating: 1,
    },
    review: valid.slice(0, 10).map((r) => {
      const d = toDateLoose(r.createdAt);
      return {
        '@type': 'Review',
        reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
        author: { '@type': 'Person', name: reviewerDisplayName(r.buyerName) },
        ...(d ? { datePublished: d.toISOString().slice(0, 10) } : {}),
        ...(clean(r.comment) ? { reviewBody: clean(r.comment) } : {}),
      };
    }),
  };
}

export type ProductJsonLdOptions = {
  product: Product;
  siteUrl?: string;
  /** Canonical listing URL (coins and Pokémon listings live on their own hosts). */
  url?: string;
  seller?: SchemaSeller | null;
  shipping?: ShippingSettings;
  reviews?: SchemaReview[] | null;
  now?: Date;
};

export function buildProductJsonLd(opts: ProductJsonLdOptions) {
  const { product, siteUrl = SITE_ORIGIN, seller = null, shipping = DEFAULT_SHIPPING_SETTINGS, reviews = null } = opts;
  const now = opts.now ?? new Date();
  const url = opts.url || `${siteUrl}${getProductUrl(product)}`;
  const brand = schemaBrand(product);
  const colorVal = product.colorway || product.color;
  const sizeVal = product.size;
  const images = (Array.isArray(product.imageUrls) ? product.imageUrls : []).filter((u) => typeof u === 'string' && u);

  const additionalProperty = [
    product.year ? { '@type': 'PropertyValue', name: 'Year', value: String(product.year) } : null,
    (product as any).set ? { '@type': 'PropertyValue', name: 'Set', value: String((product as any).set) } : null,
    product.cardNumber ? { '@type': 'PropertyValue', name: 'Card Number', value: String(product.cardNumber) } : null,
    product.gradingCompany ? { '@type': 'PropertyValue', name: 'Grading Company', value: String(product.gradingCompany) } : null,
    product.grade ? { '@type': 'PropertyValue', name: 'Grade', value: String(product.grade) } : null,
    product.condition ? { '@type': 'PropertyValue', name: 'Condition', value: String(product.condition) } : null,
    clean(product.model) ? { '@type': 'PropertyValue', name: 'Model', value: clean(product.model) } : null,
    sizeVal ? { '@type': 'PropertyValue', name: 'Size (US)', value: String(sizeVal) } : null,
    colorVal ? { '@type': 'PropertyValue', name: 'Colorway', value: String(colorVal) } : null,
  ].filter(Boolean);

  const price = currentListingPrice(product, now);
  const condition = schemaItemCondition(product.condition);
  const validUntil = offerValidUntil(product, now);

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.title,
    url,
    ...(images.length ? { image: images } : {}),
    description: product.seoDescription || product.description || `${product.title} available on Benched Australia`,
    sku: product.id,
    productID: product.id,
    category: product.category,
    // mpn is the manufacturer's part number (e.g. a sneaker style code); never our listing ID or card number.
    ...(product.styleCode && { mpn: String(product.styleCode) }),
    ...(clean(product.model) && { model: clean(product.model) }),
    ...(sizeVal && { size: String(sizeVal) }),
    ...(colorVal && { color: String(colorVal) }),
    ...(brand && { brand: { '@type': 'Brand', name: brand } }),
    ...(additionalProperty.length > 0 && { additionalProperty }),
    ...buildReviewJsonLd(reviews),
    // No Offer for a $0 listing: it isn't really for sale at that price (the page is noindex too).
    ...(hasListingPrice(price) && {
      offers: {
        '@type': 'Offer',
        url,
        priceCurrency: 'AUD',
        price: Number(price.toFixed(2)),
        ...(validUntil && { priceValidUntil: validUntil }),
        ...(condition && { itemCondition: condition }),
        availability: listingSeoState(product.status, product.quantity).availability,
        shippingDetails: buildOfferShippingDetails(price, shipping),
        hasMerchantReturnPolicy: buildReturnPolicy(siteUrl),
        ...(seller && { seller }),
      },
    }),
  };
}

/** JSON for a <script type="application/ld+json">: "<" is escaped so listing text can't close the tag. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
