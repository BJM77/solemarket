const edgeRouting = require('./src/config/edge-routing.js');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Always resolve metadata before streaming so <title>, meta description,
  // canonical, Open Graph and robots tags land in <head>. With Next 15's default
  // streaming metadata, dynamic pages (listings, /browse, /cards, /shoes, /coins,
  // /brand/*) emitted them inside <body> on live benched.au, even for crawlers:
  // Google ignores rel=canonical outside <head>, and Lighthouse SEO failed
  // meta-description. Product/category metadata reuses the page's cached
  // Firestore read, so the extra wait before first byte is small.
  htmlLimitedBots: /.*/,
  // Optional: set NEXT_DEPLOYMENT_ID at build time so Next can detect skew and hard-reload.
  // Safe when unset (no-op). Firebase App Hosting does not require this.
  ...(process.env.NEXT_DEPLOYMENT_ID
    ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID }
    : {}),
  // output: 'standalone',
  serverExternalPackages: [
    'firebase-admin',
    '@genkit-ai/google-genai',
    'genkit',
    '@google-cloud/firestore',
    'sharp',
  ],
  experimental: {
    webpackMemoryOptimizations: true,
    serverActions: {
      bodySizeLimit: '10mb',
      allowedOrigins: [
        'https://studio-3973035687-658c0.web.app',
        'https://benched.au',
        'https://www.benched.au',
        // Add localhost conditionally for dev
        ...(process.env.NODE_ENV === 'development' ? [
           'localhost:3000',
           'http://localhost:3000',
           'localhost:9007',
           'http://localhost:9007',
           'localhost:9008',
           'http://localhost:9008'
        ] : [])
      ],
    },
  },
  eslint: {
    // ESLint runs in our pre-commit hook before push; skipping in Cloud Build avoids 50m+ hangs.
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Type-checking runs in our pre-commit hook (npx tsc --noEmit) before push.
    ignoreBuildErrors: true,
  },
  images: {
    // Firebase App Hosting disables Next image optimisation unless this is explicitly false.
    // Without it, raw 2-3 MB Storage originals were shipped to phones (Lighthouse: -13 MB).
    unoptimized: false,
    // WebP only: AVIF encodes several times slower in sharp, so every uncached
    // thumbnail took ~1.3-1.7 s on first view. WebP is near-instant to encode.
    formats: ['image/webp'],
    // 480 gives phones (2-col grid, ~200 CSS px at 2-3x DPR) a closer fit than 640.
    // Capped at 1920: listing photos are never shown wider than that, and next/image uses the
    // largest width as the fallback src, which made crawlers and audits request 3840px images.
    deviceSizes: [480, 640, 750, 828, 1080, 1200, 1920],
    qualities: [25, 50, 75, 80, 90, 100],
    minimumCacheTTL: 2592000, // 30 days - product photo URLs are immutable (tokenised)
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: '**.firebaseapp.com',
      },
      {
        protocol: 'https',
        hostname: '**.appspot.com'
      },
      {
        protocol: 'https',
        hostname: '**.firebasestorage.app'
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '*.unsplash.com',
      },
    ],
  },
  // Storefront hosts on the pages middleware skips (src/config/edge-routing.js).
  async rewrites() {
    return { beforeFiles: edgeRouting.storefrontHostRewrites(), afterFiles: [], fallback: [] };
  },
  // Sitemap index lives at src/app/sitemap.xml/route.ts.
  async redirects() {
    return [
      // www -> benched.au and basketball pages on the coins/Pokémon hosts (src/config/edge-routing.js).
      ...edgeRouting.storefrontHostRedirects(),
      // Coin and TCG filter redirects that used to run in middleware (/browse, /search, /cards).
      ...edgeRouting.mainHostQueryRedirects(),
      // Routes that previously fell through to the generic category template.
      // Retired scanner tools (consolidated into Fast Bulk / Autofast).
      { source: '/scan', destination: '/sell/fast-bulk', permanent: true },
      { source: '/card-scan', destination: '/sell/fast-bulk', permanent: true },
      { source: '/sell/bulk-lister', destination: '/sell/fast-bulk', permanent: true },
      { source: '/dealsafe', destination: '/help#how-payment-works', permanent: true },
      { source: '/sell/guide', destination: '/sell', permanent: true },
      { source: '/profile/settings', destination: '/profile', permanent: false },
      // There is no separate cart page: the header bag opens the cart drawer and
      // /checkout lists the cart items. Typed or old /cart links land there.
      { source: '/cart', destination: '/checkout', permanent: false },
      // Old duplicate sign-in page.
      { source: '/log', destination: '/sign-in', permanent: true },
      { source: '/search', has: [{ type: 'query', key: 'q' }], destination: '/browse', permanent: true },
      { source: '/search', destination: '/browse', permanent: true },
      // One main address per section on the basketball site.
      { source: '/sneakers', destination: '/shoes', permanent: true },
      { source: '/collector-cards', destination: '/cards', permanent: true },
      // Retired /p/ landing pages (placeholder listings): send each to its real topic page.
      { source: '/p/jordan/1', destination: '/shoes/jordan-1-retro-high', permanent: true },
      { source: '/p/jordan/4', destination: '/shoes/jordan-4-retro', permanent: true },
      { source: '/p/nike/dunk-low', destination: '/shoes/nike-dunk-low-pandas', permanent: true },
      { source: '/p/nike/kobe-6', destination: '/shoes/kobe-6-protro', permanent: true },
      { source: '/p/panini-prizm/wembanyama', destination: '/cards/victor-wembanyama-rookie', permanent: true },
      { source: '/p/fleer/michael-jordan', destination: '/cards/michael-jordan-cards', permanent: true },
      { source: '/p/donruss-optic/anthony-edwards', destination: '/cards/donruss-optic-basketball', permanent: true },
      { source: '/p/:brand(jordan|nike)/:model*', destination: '/shoes', permanent: true },
      { source: '/p/:path*', destination: '/cards', permanent: true },
      // Trading card games live on /pokemon.
      { source: '/brand/pokemon', destination: '/pokemon', permanent: true },
      { source: '/brand/magic-the-gathering', destination: '/pokemon', permanent: true },
      { source: '/cards/pokemon-151-english-booster-boxes', destination: '/pokemon', permanent: true },
      // Common typo for /pokemon.
      { source: '/pokmon', destination: '/pokemon', permanent: true },
      { source: '/pokmon/:path*', destination: '/pokemon/:path*', permanent: true },
    ];
  },
  async headers() {
    const isDev = process.env.NODE_ENV === 'development';
    // Pages middleware skips (src/config/edge-routing.js) get the security headers it would
    // have added; middleware still sets the same values on every other page.
    const securityHeaders = [
      { key: 'Content-Security-Policy', value: edgeRouting.contentSecurityPolicy(isDev) },
      { key: 'X-XSS-Protection', value: '1; mode=block' },
      ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
    ];
    return [
      ...edgeRouting.publicCacheHeaderRules(),
      ...edgeRouting.privateNoStoreHeaderRules(),
      ...edgeRouting.filterNoindexHeaderRules(),
      {
        source: '/(.*)',
        headers: [
          ...securityHeaders,
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups', // Required for Google Sign-In popup to work
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=()', // Allow camera from same origin
          },
        ],
      },
    ];
  },
}

const { withSentryConfig } = require('@sentry/nextjs/config');

module.exports = withSentryConfig(
  nextConfig,
  {
    // For all available options, see:
    // https://github.com/getsentry/sentry-webpack-plugin#options
    silent: true,
    org: "benched",
    project: "benched-au",
  },
  {
    // For all available options, see:
    // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/
    widenClientFileUpload: true,
    transpileClientSDK: true,
    tunnelRoute: "/monitoring",
    hideSourceMaps: true,
    disableLogger: true,
    automaticVercelMonitors: true,
  }
);
