import 'server-only';
import { loadMerchantFeedListings } from '@/lib/seo/merchant-feed.server';
import { getShippingSettingsForSchema } from '@/lib/seo/listing-schema-data.server';
import { buildMerchantFeedXml, feedKind } from '@/lib/seo/google-merchant-feed';

/**
 * GET handler for the public Merchant Center feed. benched.au listings (sneakers and basketball
 * cards) by default; ?section=all adds Pokémon/TCG and coins, whose pages live on their own
 * subdomains. Read only, and cached on the CDN for an hour.
 */
export async function merchantFeedResponse(request: Request): Promise<Response> {
  const section = new URL(request.url).searchParams.get('section');
  let listings: Awaited<ReturnType<typeof loadMerchantFeedListings>> = [];
  try {
    listings = await loadMerchantFeedListings();
  } catch (err) {
    console.error('Google Merchant feed: could not read listings', err);
    // Don't cache an empty feed: Merchant Center would drop every item.
    return new Response('Feed temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' } });
  }
  if (section !== 'all') {
    listings = listings.filter((l) => {
      const k = feedKind(l.data);
      return k === 'sneakers' || k === 'cards';
    });
  }
  const shipping = await getShippingSettingsForSchema();
  const { xml, count } = buildMerchantFeedXml(listings, { shipping });
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=900, s-maxage=3600, stale-while-revalidate=7200',
      'X-Feed-Items': String(count),
    },
  });
}
