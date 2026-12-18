import { MetadataRoute } from 'next';
import { STOREFRONTS } from '@/config/storefronts';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://benched.au';
  
  const sitemaps: string[] = [`${baseUrl}/sitemap.xml`];
  if (!STOREFRONTS.coins.launched) sitemaps.push(`${baseUrl}/coins/sitemap.xml`);
  if (!STOREFRONTS.pokemon.launched) sitemaps.push(`${baseUrl}/pokemon/sitemap.xml`);

  const privateAndAppRoutes = [
    '/admin/',
    '/profile/',
    '/checkout',
    '/order',
    '/messages',
    '/sell/wizard',
    '/sell/create',
    '/sell/dashboard',
    '/sell/listings',
    '/sell/review',
    '/sell/drafts-review',
    '/sell/fast-bulk',
    '/sell/bulk',
    '/sell/bulk-csv-lister',
    '/sell/autofast',
    '/sell/proload',
    '/sell/settings',
    '/sell/payouts',
    '/seller/dashboard',
    '/seller/analytics',
    '/seller/bundles',
    '/seller/price-check',
    '/seller/onboarding',
    '/seller/agreement',
    '/samcam',
    '/procam',
    '/coincam',
    '/shoecam',
    '/gradecam',
    '/autocard',
    '/sign-in',
    '/sign-up',
    '/complete-profile',
    '/verify',
    '/dashboard',
    '/club-admin',
    '/collection/add',
    '/api/',
    // Faceted/search URLs: Google's faceted-navigation guidance is to block them from crawling.
    // Their pages also send noindex + a canonical to the clean page, for links found elsewhere.
    '/*?q=*',
    '/*?sort=*',
    '/*?minPrice=*',
    '/*?maxPrice=*',
    '/*?filter=*',
  ];

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/_next/image', '/api/og-proxy', '/api/ai-feed', '/api/feeds/google-merchant', '/feeds/google-merchant.xml', '/llms.txt', '/llms-full.txt'],
        disallow: privateAndAppRoutes,
      },
      {
        userAgent: [
          'GPTBot',
          'OAI-SearchBot',
          'ChatGPT-User',
          'ClaudeBot',
          'Claude-User',
          'Claude-SearchBot',
          'Claude-Web',
          'PerplexityBot',
          'Perplexity-User',
          'Applebot-Extended',
          'Google-Extended',
          'GoogleOther',
          'cohere-ai',
          'Meta-ExternalAgent',
          'CCBot',
        ],
        allow: ['/', '/api/ai-feed', '/llms.txt', '/llms-full.txt'],
        disallow: privateAndAppRoutes,
      }
    ],
    sitemap: sitemaps.length === 1 ? sitemaps[0] : sitemaps,
  };
}
