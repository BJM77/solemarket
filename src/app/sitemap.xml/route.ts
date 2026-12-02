import { generateSitemaps } from '../sitemap';
import { sitemapIndexLocs } from '@/lib/seo/sitemap';

/**
 * Sitemap index at /sitemap.xml (the URL robots.txt advertises). Next serves the
 * chunked sitemaps from src/app/sitemap.ts at /sitemap/{id}.xml but publishes no index,
 * so this lists those chunks plus the coins and Pokémon sitemaps (while those
 * storefronts live under benched.au/coins and benched.au/pokemon).
 */
export const revalidate = 3600;

export async function GET() {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://benched.au').replace(/\/$/, '');
  const ids = await generateSitemaps();
  const locs = sitemapIndexLocs(baseUrl, ids.map(({ id }) => id));
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locs.map((loc) => `  <sitemap><loc>${loc}</loc></sitemap>`).join('\n')}
</sitemapindex>`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
