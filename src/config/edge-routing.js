/**
 * Public, cacheable pages that are served WITHOUT middleware (CommonJS so next.config.js can load it).
 *
 * Firebase App Hosting never caches a route that middleware matches: it sends those with
 * `Cache-Control: no-store` (or `private`), so every visit was a full trip to Cloud Run and
 * Cloudflare showed DYNAMIC. The homepage, the info pages and listing pages don't need
 * middleware on benched.au (no sign-in check, no per-request headers), so src/middleware.ts
 * skips them and the few things middleware did for them happen here instead:
 *
 * - security headers and the CSP (see next.config.js headers()),
 * - www.benched.au -> benched.au,
 * - the coins and Pokémon storefront hosts (coins.benched.au, pokemon.benched.au), whose
 *   host routing in src/lib/storefront-routing.ts is mirrored by the rewrites/redirects below.
 * - /browse, /search and /cards query redirects (coin filters to /coins/browse, TCG to /pokemon).
 *
 * Keep MIDDLEWARE_SKIP_SOURCE in src/middleware.ts in sync with these lists
 * (src/config/edge-routing.test.ts checks both, and that the host rules match the middleware).
 */

/** Info pages served the same on every host (SHARED_SEGMENTS in storefront-routing.ts). */
const SHARED_INFO_PAGES = [
  'help', 'terms', 'privacy', 'about', 'contact', 'dmca', 'report-infringement', 'prohibited-items', 'safety-tips',
];

/** Basketball-site info pages: on the coins/Pokémon hosts they send the visitor back to benched.au. */
const MAIN_INFO_PAGES = ['authenticity', 'size-guide', 'how-it-works', 'drops', 'card-drops', 'guides', 'journal', 'players', 'sets', 'perth'];

/** Cache-Control for public pages that are the same for every visitor. */
const PUBLIC_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=600';

const MAIN_ORIGIN = 'https://benched.au';

// Live hosts and their local test hosts (pokemon.localhost / coins.localhost). App Hosting passes
// the visitor's host in x-forwarded-host, so each rule is written for both headers.
const POKEMON_HOST = 'pokemon\\.(?:benched\\.au|localhost)';
const COINS_HOST = 'coins\\.(?:benched\\.au|localhost)';
const POKEMON_LIVE_HOST = 'pokemon\\.benched\\.au';
const COINS_LIVE_HOST = 'coins\\.benched\\.au';

// Matched as headers, not `type: 'host'`: a host match adds a `host` param that Next would
// append to a rewrite's destination query (/pokemon?host=...).
const HOST_HEADER_SUFFIX = '(?::\\d+)?\\.?(?:,.*)?';

function hostConditions(hostRe) {
  return [
    [{ type: 'header', key: 'host', value: `${hostRe}${HOST_HEADER_SUFFIX}` }],
    [{ type: 'header', key: 'x-forwarded-host', value: `${hostRe}${HOST_HEADER_SUFFIX}` }],
  ];
}

/** One rule per host header variant. */
function forHost(hostRe, rule) {
  return hostConditions(hostRe).map((has) => ({ ...rule, has }));
}

const infoPagesSource = (pages) => `/:page(${pages.join('|')})/:rest*`;


// e2e and local next start use localhost:9007 (playwright.config.ts). Next can't interpolate
// a port into a redirect origin, so only this port is mirrored here; live hosts use MAIN_ORIGIN.
const LOCAL_E2E_ORIGIN = 'http://localhost:9007';
function localE2eConditions(prefix) {
  const value = `${prefix}\\.localhost(?::9007)?\\.?(?:,.*)?`;
  return [
    [{ type: 'header', key: 'host', value }],
    [{ type: 'header', key: 'x-forwarded-host', value }],
  ];
}
function forLocalE2e(prefix, rule) {
  return localE2eConditions(prefix).map((has) => ({
    ...rule,
    has,
    destination: `${LOCAL_E2E_ORIGIN}${rule.destination}`,
    permanent: true,
  }));
}

/** beforeFiles rewrites: storefront hosts on the paths middleware skips. */
function storefrontHostRewrites() {
  return [
    // pokemon.benched.au: "/" is the Pokémon storefront; a card listing is served by /pokemon/{slug}/{id}.
    ...forHost(POKEMON_HOST, { source: '/', destination: '/pokemon' }),
    ...forHost(POKEMON_HOST, { source: '/browse', destination: '/pokemon' }),
    ...forHost(POKEMON_HOST, { source: '/cards/:slug((?!(?:page|sell)/)[^/]+)/:id', destination: '/pokemon/:slug/:id' }),
    // coins.benched.au: "/" is the coins storefront; /browse is the coins browse grid.
    ...forHost(COINS_HOST, { source: '/', destination: '/coins' }),
    ...forHost(COINS_HOST, { source: '/browse', destination: '/coins/browse' }),
  ];
}

/** Redirects: www -> apex, and basketball-site pages requested on the storefront hosts. */
function storefrontHostRedirects() {
  const toMain = (source, destination) => ({ source, destination: `${MAIN_ORIGIN}${destination}`, permanent: true });
  return [
    ...forHost('www\\.benched\\.au', toMain('/:path*', '/:path*')),
    // Pokémon host: sneakers, topic pages, coins and basketball info pages live on benched.au.
    ...forHost(POKEMON_LIVE_HOST, toMain('/shoes', '/shoes')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/shoes/:path+', '/shoes/:path+')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/cards', '/cards')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/cards/:slug((?!page$)[^/]+)', '/cards/:slug')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/coins', '/coins')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/coins/:path+', '/coins/:path+')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/multibuy', '/multibuy')),
    ...forHost(POKEMON_LIVE_HOST, toMain('/wtb', '/wtb')),
    ...forHost(POKEMON_LIVE_HOST, toMain(infoPagesSource(MAIN_INFO_PAGES), '/:page/:rest*')),
    // Coins host: card, sneaker, Pokémon and other main-site pages live on benched.au.
    ...forHost(COINS_LIVE_HOST, toMain('/cards', '/cards')),
    ...forHost(COINS_LIVE_HOST, toMain('/cards/:path+', '/cards/:path+')),
    ...forHost(COINS_LIVE_HOST, toMain('/shoes', '/shoes')),
    ...forHost(COINS_LIVE_HOST, toMain('/shoes/:path+', '/shoes/:path+')),
    ...forHost(COINS_LIVE_HOST, toMain('/pokemon', '/pokemon')),
    ...forHost(COINS_LIVE_HOST, toMain('/pokemon/:path+', '/pokemon/:path+')),
    ...forHost(COINS_LIVE_HOST, toMain('/multibuy', '/multibuy')),
    ...forHost(COINS_LIVE_HOST, toMain('/wtb', '/wtb')),
    ...forHost(COINS_LIVE_HOST, toMain(infoPagesSource(MAIN_INFO_PAGES), '/:page/:rest*')),
    // Local e2e hosts (pokemon.localhost:9007, coins.localhost:9007): same exits as the live hosts.
    ...forLocalE2e('pokemon', { source: '/shoes', destination: '/shoes' }),
    ...forLocalE2e('pokemon', { source: '/shoes/:path+', destination: '/shoes/:path+' }),
    ...forLocalE2e('pokemon', { source: '/cards', destination: '/cards' }),
    ...forLocalE2e('pokemon', { source: '/coins', destination: '/coins' }),
    ...forLocalE2e('pokemon', { source: '/coins/:path+', destination: '/coins/:path+' }),
    ...forLocalE2e('pokemon', { source: '/multibuy', destination: '/multibuy' }),
    ...forLocalE2e('pokemon', { source: '/wtb', destination: '/wtb' }),
    ...forLocalE2e('coins', { source: '/cards', destination: '/cards' }),
    ...forLocalE2e('coins', { source: '/cards/:path+', destination: '/cards/:path+' }),
    ...forLocalE2e('coins', { source: '/shoes', destination: '/shoes' }),
    ...forLocalE2e('coins', { source: '/shoes/:path+', destination: '/shoes/:path+' }),
    ...forLocalE2e('coins', { source: '/pokemon', destination: '/pokemon' }),
    ...forLocalE2e('coins', { source: '/pokemon/:path+', destination: '/pokemon/:path+' }),
    ...forLocalE2e('coins', { source: '/multibuy', destination: '/multibuy' }),
    ...forLocalE2e('coins', { source: '/wtb', destination: '/wtb' }),
  ];
}

/** Paths that get PUBLIC_CACHE_CONTROL (exactly the pages middleware skips). */
function publicCacheSources() {
  return [
    '/',
    infoPagesSource([...SHARED_INFO_PAGES, ...MAIN_INFO_PAGES]),
    // Public section indexes and boards. /coins/sell and /pokemon/sell stay off this list.
    '/:page(browse|multibuy|wtb)',
    '/:section(cards|shoes|coins|pokemon)',
    // Listing pages (/cards/{slug}/{id}, /shoes/..., /coins/..., /pokemon/...) and topic pages.
    '/:section(cards|shoes|coins|pokemon)/:slug((?!(?:page|sell)/)[^/]+)/:id',
    '/:section(cards|shoes)/:slug((?!page$)[^/]+)',
  ];
}

/** Storefront hosts (either header): their "/" is a different page, so it isn't given the public cache header. */
const STOREFRONT_HOST_MISSING = [
  { type: 'header', key: 'host', value: `(?:${POKEMON_HOST}|${COINS_HOST})${HOST_HEADER_SUFFIX}` },
  { type: 'header', key: 'x-forwarded-host', value: `(?:${POKEMON_HOST}|${COINS_HOST})${HOST_HEADER_SUFFIX}` },
];

/** next.config headers(): PUBLIC_CACHE_CONTROL on the pages middleware skips (benched.au only). */
function publicCacheHeaderRules() {
  return publicCacheSources().map((source) => ({
    source,
    missing: STOREFRONT_HOST_MISSING,
    headers: [{ key: 'Cache-Control', value: PUBLIC_CACHE_CONTROL }],
  }));
}

/**
 * Signed-in and checkout pages: never stored by a CDN or the browser cache, whatever Next would
 * send (a static /checkout shell otherwise gets s-maxage=3600), so a Cloudflare cache rule can't
 * pick them up by mistake.
 */
const PRIVATE_PAGES = ['checkout', 'cart', 'profile', 'collection', 'wants', 'sell', 'admin', 'sign-in', 'sign-up', 'dashboard', 'messages', 'orders', 'order'];
const PRIVATE_CACHE_CONTROL = 'private, no-cache, no-store, max-age=0, must-revalidate';
function privateNoStoreHeaderRules() {
  return [{
    source: `/:page(${PRIVATE_PAGES.join('|')})/:rest*`,
    headers: [{ key: 'Cache-Control', value: PRIVATE_CACHE_CONTROL }],
  }];
}

/** Middleware sends X-Robots-Tag noindex for filtered URLs; same for the pages it skips. */
const FILTER_PARAMS = ['price', 'size', 'condition', 'brand', 'model', 'sort', 'colorway'];
function filterNoindexHeaderRules() {
  return publicCacheSources().flatMap((source) => FILTER_PARAMS.map((key) => ({
    source,
    has: [{ type: 'query', key }],
    headers: [{ key: 'X-Robots-Tag', value: 'noindex, follow' }],
  })));
}

function contentSecurityPolicy(isDev) {
  return `
    default-src 'self';
    script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval'" : ""} https://apis.google.com https://www.googletagmanager.com https://js.stripe.com https://m.stripe.network https://cdn.jsdelivr.net https://static.cloudflareinsights.com https://connect.facebook.net;
    worker-src 'self' blob:;
    style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
    img-src 'self' data: blob: https: *.googleapis.com *.firebasestorage.app *.firebaseapp.com https://www.facebook.com *.unsplash.com;
    font-src 'self' https://fonts.gstatic.com;
    object-src 'none';
    base-uri 'self';
    form-action 'self' https://www.facebook.com;
    frame-ancestors 'none';
    frame-src https://js.stripe.com https://hooks.stripe.com https://*.firebaseapp.com https://www.facebook.com;
    connect-src 'self' https://*.googleapis.com https://firebaseremoteconfig.googleapis.com https://*.firebasestorage.app https://*.firebaseapp.com https://www.googletagmanager.com https://www.google-analytics.com https://api.stripe.com https://maps.googleapis.com https://*.facebook.com blob: data:;
    ${isDev ? '' : 'upgrade-insecure-requests;'}
  `.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Query redirects that middleware used to do for /browse, /search and /cards on benched.au
 * (coin filters go to /coins/browse; TCG filters go to /pokemon). They have to live here
 * because those paths now skip middleware so they can be CDN-cached.
 * Restricted to the main host so coins.benched.au/browse and pokemon.benched.au/browse
 * keep their storefront rewrites.
 */
// Next.js wraps has.value as new RegExp("^" + value + "$"), and does not accept an "i" flag,
// so letters are expanded to character classes instead of (?i).
function caseInsensitivePattern(source) {
  let out = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\' && i + 1 < source.length) { out += c + source[++i]; continue; }
    if (c === '[') {
      const end = source.indexOf(']', i);
      out += source.slice(i, end === -1 ? source.length : end + 1);
      i = end === -1 ? source.length - 1 : end;
      continue;
    }
    if (/[A-Za-z]/.test(c)) out += `[${c.toUpperCase()}${c.toLowerCase()}]`;
    else out += c;
  }
  return out;
}

const COIN_QUERY_RE = caseInsensitivePattern('.*(?:coins?|bullion|numismat|banknote).*');
// Same idea as isTcgRedirectValue: recognised TCG names, but not a bare "Magic" / "Magic Cards".
const TCG_QUERY_RE = caseInsensitivePattern('(?!magic(?:\\s*cards?)?$)(?:.*pok[eéÉ]mon.*|.*magic\\s*:?\\s*the\\s*gathering.*|.*\\bmtg\\b.*|.*wizards\\s+of\\s+the\\s+coast.*|mtg(?:\\s*cards)?|.*yu-?gi-?oh!?.*|.*\\byugioh\\b.*|.*\\bone\\s*piece\\b.*|.*\\blorcana\\b.*|.*\\bdigimon\\b.*|.*\\bdragon\\s*balls?\\b.*|.*\\bflesh\\s*(?:and|&)\\s*blood\\b.*|.*weiss\\s*schwarz.*|.*\\bstar\\s*wars\\s*unlimited\\b.*|.*\\bcardfight(?:\\s*vanguard)?\\b.*|.*\\bshadowverse\\b.*|.*\\bunion\\s*arena\\b.*|.*\\bgundam\\s+card\\s+game\\b.*|.*\\btrading\\s+card\\s+games?\\b.*|.*\\bcollectible\\s+card\\s+games?\\b.*)');

function mainHostQueryRedirects() {
  const onMain = (rule) => ({ ...rule, missing: STOREFRONT_HOST_MISSING, permanent: false });
  const coin = ['/browse', '/search'].flatMap((source) => (
    ['category', 'subCategory'].map((key) => onMain({
      source,
      has: [{ type: 'query', key, value: COIN_QUERY_RE }],
      destination: '/coins/browse',
    }))
  ));
  const tcg = ['/browse', '/search', '/cards'].flatMap((source) => (
    ['subCategory', 'brand', 'category'].map((key) => onMain({
      source,
      has: [{ type: 'query', key, value: TCG_QUERY_RE }],
      destination: '/pokemon',
    }))
  ));
  return [...coin, ...tcg];
}

module.exports = {
  SHARED_INFO_PAGES,
  MAIN_INFO_PAGES,
  PUBLIC_CACHE_CONTROL,
  storefrontHostRewrites,
  storefrontHostRedirects,
  mainHostQueryRedirects,
  publicCacheSources,
  publicCacheHeaderRules,
  privateNoStoreHeaderRules,
  PRIVATE_CACHE_CONTROL,
  filterNoindexHeaderRules,
  contentSecurityPolicy,
};
