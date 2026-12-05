import { describe, it, expect, vi } from 'vitest';
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';
import { matchHas, prepareDestination } from 'next/dist/shared/lib/router/utils/prepare-destination';
import { getMiddlewareMatchers } from 'next/dist/build/analysis/get-page-static-info';
import { NextRequest } from 'next/server';

vi.mock('@/lib/constants', () => ({ SUPER_ADMIN_UIDS: [], SUPER_ADMIN_EMAILS: [] }));

import { config as middlewareConfig, middleware } from '@/middleware';
import { routeCoinsHost, routePokemonHost } from '@/lib/storefront-routing';
import { STOREFRONTS } from '@/config/storefronts';
import edgeRouting from './edge-routing.js';

const edge = edgeRouting as any;

type Rule = { source: string; destination?: string; has?: any[]; missing?: any[]; headers?: { key: string; value: string }[] };

const matcher = new RegExp(getMiddlewareMatchers(middlewareConfig.matcher as any, { basePath: '' } as any)[0].regexp);
const runsMiddleware = (path: string) => matcher.test(path);

/** First config rule matching (path, headers), with its destination filled in, as Next applies it. */
function firstRule(rules: Rule[], path: string, headers: Record<string, string>, query: Record<string, string> = {}) {
  for (const rule of rules) {
    const params = getPathMatch(rule.source, { removeUnnamedParams: true })(path);
    if (!params) continue;
    const hasParams = matchHas({ headers, query } as any, query, rule.has, rule.missing);
    if (!hasParams) continue;
    if (!rule.destination) return { rule };
    const { newUrl, parsedDestination } = prepareDestination({
      appendParamsToQuery: true, destination: rule.destination, params: { ...params, ...hasParams }, query: {},
    } as any);
    const origin = parsedDestination.hostname ? `${parsedDestination.protocol}//${parsedDestination.hostname}${parsedDestination.port ? `:${parsedDestination.port}` : ''}` : '';
    const qs = new URLSearchParams(parsedDestination.query as any).toString();
    return { rule, url: `${origin}${newUrl}${qs ? `?${qs}` : ''}` };
  }
  return null;
}

/** What next.config does for a request middleware skips: redirect, rewrite or serve as-is. */
function configRoute(path: string, host: string, viaForwardedHost = false) {
  const headers: Record<string, string> = viaForwardedHost ? { host: 'internal.run.app', 'x-forwarded-host': host } : { host };
  const redirect = firstRule(edge.storefrontHostRedirects(), path, headers);
  if (redirect) return { type: 'redirect', url: redirect.url };
  const rewrite = firstRule(edge.storefrontHostRewrites(), path, headers);
  if (rewrite) return { type: 'rewrite', pathname: rewrite.url };
  return { type: 'next' };
}

const SKIPPED = [
  '/', '/help', '/terms', '/privacy', '/about', '/contact', '/dmca', '/report-infringement', '/prohibited-items',
  '/safety-tips', '/authenticity', '/size-guide', '/how-it-works', '/drops', '/card-drops', '/guides',
  '/guides/how-to-spot-fakes', '/journal', '/journal/some-post', '/cards/chet-holmgren-panini/AbC123',
  '/shoes/nike-dunk-low/XyZ789', '/coins/2023-coin/jfg1MNbwSkdLTzGvFMMv', '/cards/wembanyama-rookie', '/shoes/jordan-1',
  '/players', '/players/victor-wembanyama', '/sets', '/sets/2023-24-panini-prizm-basketball',
  '/browse', '/cards', '/shoes', '/coins', '/pokemon', '/pokemon/x/y', '/multibuy', '/wtb',
];
const KEPT = [
  '/cards/page/2', '/shoes/page/3',
  '/cards/page', '/coins/browse', '/coins/sell', '/coins/sell/x', '/pokemon/sell', '/admin', '/admin/x', '/sell', '/sell/dashboard',
  '/seller/abc', '/sign-in', '/checkout', '/cart', '/profile', '/product/abc', '/sitemap.xml', '/robots.txt',
  '/helpers', '/about-us', '/playersx', '/settings', '/sets-and-more', '/cards/a/b/c', '/messages', '/orders', '/monitoring', '/collection', '/collection/abc', '/collection/sets', '/collection/sets/2023-24-panini-prizm', '/wants',
];

describe('middleware matcher', () => {
  it.each(SKIPPED)('skips the cacheable page %s', (p) => expect(runsMiddleware(p)).toBe(false));
  it.each(KEPT)('still runs on %s', (p) => expect(runsMiddleware(p)).toBe(true));

  it('gives the public cache header to exactly the pages middleware skips', () => {
    const cached = (p: string) => Boolean(firstRule(edge.publicCacheHeaderRules(), p, { host: 'benched.au' }));
    for (const p of SKIPPED) expect(cached(p), p).toBe(true);
    for (const p of KEPT) expect(cached(p), p).toBe(false);
  });

  it('never gives the public cache header on the storefront hosts', () => {
    expect(firstRule(edge.publicCacheHeaderRules(), '/', { host: 'pokemon.benched.au' })).toBeNull();
    expect(firstRule(edge.publicCacheHeaderRules(), '/', { host: 'x.run.app', 'x-forwarded-host': 'coins.benched.au' })).toBeNull();
  });

  it('marks signed-in and checkout pages no-store', () => {
    for (const p of ['/checkout', '/cart', '/profile', '/profile/orders', '/collection', '/collection/abc', '/collection/add', '/collection/sets', '/collection/sets/2023-24-panini-prizm', '/wants', '/sell', '/sell/dashboard', '/admin', '/admin/x', '/sign-in', '/messages']) {
      const hit = firstRule(edge.privateNoStoreHeaderRules(), p, { host: 'benched.au' });
      expect(hit?.rule.headers?.[0].value, p).toBe('private, no-cache, no-store, max-age=0, must-revalidate');
    }
    for (const p of ['/', '/sellers', '/seller/abc', '/signup-guide', '/cards/x/y']) {
      expect(firstRule(edge.privateNoStoreHeaderRules(), p, { host: 'benched.au' }), p).toBeNull();
    }
  });

  it('uses the agreed Cache-Control value', () => {
    expect(edge.PUBLIC_CACHE_CONTROL).toBe('public, s-maxage=300, stale-while-revalidate=600');
  });

  it('sends coin and TCG filters on the main host to the right storefront', () => {
    const rules = edge.mainHostQueryRedirects();
    const host = { host: 'benched.au' };
    expect(firstRule(rules, '/browse', host, { category: 'Coins' })?.url).toBe('/coins/browse');
    expect(firstRule(rules, '/browse', host, { category: 'Bullion' })?.url).toBe('/coins/browse');
    expect(firstRule(rules, '/search', host, { subCategory: 'Australian Coins' })?.url).toBe('/coins/browse');
    expect(firstRule(rules, '/browse', host, { subCategory: 'Pokemon' })?.url).toBe('/pokemon');
    expect(firstRule(rules, '/cards', host, { subCategory: 'Yu-Gi-Oh!' })?.url).toBe('/pokemon');
    expect(firstRule(rules, '/browse', host, { subCategory: 'Magic: The Gathering' })?.url).toBe('/pokemon');
    expect(firstRule(rules, '/browse', host, { subCategory: 'MTG' })?.url).toBe('/pokemon');
    // A bare "Magic" must not leave the basketball site (Orlando Magic / Magic Johnson).
    expect(firstRule(rules, '/browse', host, { subCategory: 'Magic' })).toBeNull();
    expect(firstRule(rules, '/browse', host, { category: 'Sneakers' })).toBeNull();
    expect(firstRule(rules, '/browse', { host: 'pokemon.benched.au' }, { category: 'Coins' })).toBeNull();
    expect(firstRule(rules, '/browse', { host: 'coins.benched.au' }, { category: 'Coins' })).toBeNull();
  });

  it('noindexes filtered URLs on the skipped pages, like middleware', () => {
    expect(firstRule(edge.filterNoindexHeaderRules(), '/cards/wembanyama-rookie', { host: 'benched.au' })).toBeNull();
    const r = edge.filterNoindexHeaderRules().find((x: Rule) => x.source.startsWith('/:section(cards|shoes)/') && x.has?.[0].key === 'sort');
    expect(r.headers[0].value).toBe('noindex, nofollow');
  });
});

describe('storefront hosts on the pages middleware skips', () => {
  const url = (host: string, path: string) => new URL(`https://${host}${path}`);
  for (const host of ['pokemon.benched.au', 'coins.benched.au']) {
    const route = host.startsWith('pokemon') ? routePokemonHost : routeCoinsHost;
    for (const viaForwardedHost of [false, true]) {
      it.each(SKIPPED)(`${host}${viaForwardedHost ? ' (x-forwarded-host)' : ''} %s matches middleware`, (p) => {
        expect(configRoute(p, host, viaForwardedHost)).toEqual(route(p, '', url(host, p), host));
      });
    }
  }

  it('serves the local test hosts too (rewrites, plus e2e redirects on port 9007)', () => {
    expect(configRoute('/', 'pokemon.localhost:9007', true)).toEqual({ type: 'rewrite', pathname: '/pokemon' });
    expect(configRoute('/browse', 'pokemon.localhost:9007', true)).toEqual({ type: 'rewrite', pathname: '/pokemon' });
    expect(configRoute('/cards/e2e-bronze-card-1/e2e-bronze-1', 'pokemon.localhost:9007', true))
      .toEqual({ type: 'rewrite', pathname: '/pokemon/e2e-bronze-card-1/e2e-bronze-1' });
    expect(configRoute('/shoes', 'pokemon.localhost:9007', true)).toEqual({ type: 'redirect', url: 'http://localhost:9007/shoes' });
    expect(configRoute('/', 'coins.localhost:9017')).toEqual({ type: 'rewrite', pathname: '/coins' });
    expect(configRoute('/', 'coins.localhost:9007', true)).toEqual({ type: 'rewrite', pathname: '/coins' });
    expect(configRoute('/browse', 'coins.localhost:9007', true)).toEqual({ type: 'rewrite', pathname: '/coins/browse' });
    expect(configRoute('/shoes', 'coins.localhost:9007', true)).toEqual({ type: 'redirect', url: 'http://localhost:9007/shoes' });
  });

  it('leaves benched.au alone and sends www to the apex', () => {
    for (const p of SKIPPED) expect(configRoute(p, 'benched.au', true)).toEqual({ type: 'next' });
    expect(configRoute('/cards/x/abc', 'www.benched.au')).toEqual({ type: 'redirect', url: 'https://benched.au/cards/x/abc' });
  });

  it('needs updating when a storefront launches on its own host', () => {
    // routeMainHost then redirects benched.au/coins/... away, and pokemonPublicUrl changes:
    // add the matching redirects to src/config/edge-routing.js before flipping these.
    expect(STOREFRONTS.coins.launched).toBe(false);
    expect(STOREFRONTS.pokemon.launched).toBe(false);
  });
});

describe('security headers', () => {
  it('next.config sends the same CSP middleware sends', async () => {
    const res = await middleware(new NextRequest('https://benched.au/browse', { headers: { host: 'benched.au' } }));
    expect(res.headers.get('Content-Security-Policy')).toBe(edge.contentSecurityPolicy(process.env.NODE_ENV === 'development'));
  });
});
