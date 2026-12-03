import 'server-only';
import { unstable_cache } from 'next/cache';
import { firestoreDb } from '@/lib/firebase/admin';
import { getSystemSettingsAdmin } from '@/services/settings-service';
import { DEFAULT_SHIPPING_SETTINGS, type ShippingSettings } from '@/lib/pricing';
import { toDateLoose, type SchemaReview } from '@/lib/seo/product-jsonld';

/** The freight charge and free-shipping threshold the checkout uses, cached for an hour (read only). */
const loadShipping = unstable_cache(
  async (): Promise<ShippingSettings> => {
    const s = await getSystemSettingsAdmin();
    return { freightCharge: s.freightCharge, freeShippingThreshold: s.freeShippingThreshold };
  },
  ['seo-shipping-settings-v1'],
  { revalidate: 3600 }
);

export async function getShippingSettingsForSchema(): Promise<ShippingSettings> {
  try {
    return await loadShipping();
  } catch {
    return DEFAULT_SHIPPING_SETTINGS;
  }
}

/**
 * Published verified-purchase reviews for one listing (read only). Reviews held for moderation
 * live in reviews_pending, never in this collection. Returns [] on any error, so Product markup
 * never claims a rating it could not read.
 */
export async function getPublishedReviewsForSchema(productId: string): Promise<SchemaReview[]> {
  try {
    const snap = await firestoreDb.collection('reviews').where('productId', '==', productId).limit(25).get();
    return snap.docs
      .map((d: any) => d.data() || {})
      .filter((r: any) => r.status !== 'pending_moderation' && Number.isFinite(Number(r.rating)))
      .map((r: any) => ({
        rating: Number(r.rating),
        comment: typeof r.comment === 'string' ? r.comment : undefined,
        buyerName: typeof r.buyerName === 'string' ? r.buyerName : undefined,
        createdAt: toDateLoose(r.createdAt)?.toISOString(),
      }));
  } catch (e) {
    console.error('[seo] could not read reviews for', productId, e);
    return [];
  }
}
