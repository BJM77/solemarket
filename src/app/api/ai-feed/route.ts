import { NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase/admin';
import { SITE_NAME, SITE_URL } from '@/config/brand';
import {
  MARKETPLACE_DESCRIPTION,
  MARKETPLACE_SECTIONS,
  buildAiFeedItem,
  includeInAiFeed,
  type FeedSeller,
} from '@/lib/seo/ai-feed';

export const revalidate = 1800; // 30 minutes cache

const MAX_ITEMS = 500;

/** Public seller fields for each seller id (read-only, Admin SDK; never private fields). */
async function loadSellers(ids: string[]): Promise<Map<string, FeedSeller>> {
  const out = new Map<string, FeedSeller>();
  const valid = ids.filter((id) => id && typeof id === 'string' && !id.includes('/') && id.length <= 128);
  if (!valid.length) return out;
  try {
    const snaps = await firestoreDb.getAll(...valid.map((id) => firestoreDb.collection('users').doc(id)));
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const d = snap.data() || {};
      out.set(snap.id, {
        storeName: d.storeName || null,
        businessName: d.businessName || null,
        displayName: d.displayName || null,
        isVerified: d.isVerified === true,
      });
    }
  } catch (e) {
    console.error('AI Feed: seller lookup failed', (e as Error)?.message);
  }
  return out;
}

/**
 * AI Search & Agent Feed Endpoint
 * Structured JSON feed for AI search engines (ChatGPT, Perplexity, Claude, Gemini, Meta AI,
 * Apple Intelligence): every live, priced listing on Benched (sneakers, basketball cards,
 * Pokémon & trading cards, coins & bullion) with its canonical URL.
 */
export async function GET() {
  const baseUrl = SITE_URL || 'https://benched.au';

  try {
    const productsSnap = await firestoreDb
      .collection('products')
      .where('status', '==', 'available')
      .limit(MAX_ITEMS)
      .get();

    const docs = productsSnap.docs.filter((doc: any) => includeInAiFeed(doc.data() || {}));
    const sellerIds = Array.from(new Set(docs.map((doc: any) => doc.data()?.sellerId).filter(Boolean))) as string[];
    const sellers = await loadSellers(sellerIds);

    const items = docs.map((doc: any) => {
      const data = doc.data() || {};
      return buildAiFeedItem(doc.id, data, data.sellerId ? sellers.get(data.sellerId) : null);
    });

    const aiManifest = {
      marketplace: SITE_NAME,
      url: baseUrl,
      description: MARKETPLACE_DESCRIPTION,
      location: 'Australia',
      accepted_currencies: ['AUD'],
      supported_payment_methods: [
        'PayID (paid directly to the seller)',
        'Cash on pickup'
      ],
      categories: [...MARKETPLACE_SECTIONS],
      total_active_listings: items.length,
      last_updated: new Date().toISOString(),
      items,
    };

    return NextResponse.json(aiManifest, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=3600',
      },
    });
  } catch (error: any) {
    console.error('AI Feed error:', error);
    return NextResponse.json(
      { error: 'Failed to generate AI product feed' },
      { status: 500 }
    );
  }
}
