import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/constants', () => ({ SUPER_ADMIN_UIDS: [], SUPER_ADMIN_EMAILS: [] }));

import { middleware } from './middleware';

const req = (url: string, host?: string) => new NextRequest(url, { headers: host ? { host } : {} });

describe('middleware storefront routing', () => {
  it('rewrites coins.benched.au requests into /coins', async () => {
    const res = await middleware(req('https://coins.benched.au/browse?q=penny', 'coins.benched.au'));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://coins.benched.au/coins/browse?q=penny');
  });
  it('rewrites the coins homepage', async () => {
    const res = await middleware(req('https://coins.benched.au/', 'coins.benched.au'));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://coins.benched.au/coins');
  });
  it('redirects basketball listings on the coins host back to benched.au', async () => {
    const res = await middleware(req('https://coins.benched.au/cards/x/abc', 'coins.benched.au'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://benched.au/cards/x/abc');
  });
  it('serves the coins sitemap on the coins host', async () => {
    const res = await middleware(req('https://coins.benched.au/sitemap.xml', 'coins.benched.au'));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://coins.benched.au/coins/sitemap.xml');
  });
  it('no longer bounces /coins on benched.au to the homepage', async () => {
    const res = await middleware(req('https://benched.au/coins/2023-coin/jfg1MNbwSkdLTzGvFMMv', 'benched.au'));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });
  it('sends /browse?category=Coins on benched.au to the coins storefront', async () => {
    const res = await middleware(req('https://benched.au/browse?category=Coins&q=penny', 'benched.au'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://benched.au/coins/browse?q=penny');
  });
  it('requires sign-in for the coins sell form on either host', async () => {
    const a = await middleware(req('https://benched.au/coins/sell', 'benched.au'));
    expect(a.status).toBe(307);
    expect(a.headers.get('location')).toContain('/sign-in?redirect=%2Fcoins%2Fsell');
    const b = await middleware(req('https://coins.benched.au/sell', 'coins.benched.au'));
    expect(b.status).toBe(307);
    expect(b.headers.get('location')).toContain('/sign-in?redirect=%2Fsell');
  });
  it('requires sign-in for the Pokémon sell form on either host', async () => {
    const a = await middleware(req('https://benched.au/pokemon/sell', 'benched.au'));
    expect(a.status).toBe(307);
    expect(a.headers.get('location')).toContain('/sign-in?redirect=%2Fpokemon%2Fsell');
    const b = await middleware(req('https://pokemon.benched.au/sell', 'pokemon.benched.au'));
    expect(b.status).toBe(307);
    expect(b.headers.get('location')).toContain('/sign-in?redirect=%2Fsell');
    expect(b.headers.get('location')).toContain('pokemon.benched.au');
  });
  it('leaves basketball pages alone', async () => {
    const res = await middleware(req('https://benched.au/cards', 'benched.au'));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('rewrites the pokemon.benched.au homepage and browse to the Pokémon storefront', async () => {
    const home = await middleware(req('https://pokemon.benched.au/', 'pokemon.benched.au'));
    expect(home.headers.get('x-middleware-rewrite')).toBe('https://pokemon.benched.au/pokemon');
    const browse = await middleware(req('https://pokemon.benched.au/browse?q=charizard', 'pokemon.benched.au'));
    expect(browse.headers.get('x-middleware-rewrite')).toBe('https://pokemon.benched.au/pokemon?q=charizard');
  });
  it('serves card listings on the Pokémon host from the Pokémon listing page', async () => {
    const res = await middleware(req('https://pokemon.benched.au/cards/charizard/abc123', 'pokemon.benched.au'));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://pokemon.benched.au/pokemon/charizard/abc123');
  });
  it('serves the Pokémon sitemap and robots on the Pokémon host', async () => {
    const res = await middleware(req('https://pokemon.benched.au/sitemap.xml', 'pokemon.benched.au'));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://pokemon.benched.au/pokemon/sitemap.xml');
    const robots = await middleware(req('https://pokemon.benched.au/robots.txt', 'pokemon.benched.au'));
    expect(robots.headers.get('x-middleware-rewrite')).toBe('https://pokemon.benched.au/pokemon/robots.txt');
  });
  it('sends basketball pages on the Pokémon host back to benched.au', async () => {
    const res = await middleware(req('https://pokemon.benched.au/shoes?size=10', 'pokemon.benched.au'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://benched.au/shoes?size=10');
  });
  it('uses x-forwarded-host to detect the Pokémon host (App Hosting)', async () => {
    const r = new NextRequest('https://backend.example.run.app/', { headers: { host: 'backend.example.run.app', 'x-forwarded-host': 'pokemon.benched.au' } });
    const res = await middleware(r);
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://backend.example.run.app/pokemon');
  });
  it('leaves benched.au/pokemon on benched.au (no redirect before launch)', async () => {
    const res = await middleware(req('https://benched.au/pokemon', 'benched.au'));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('redirects www.benched.au to the apex', async () => {
    const res = await middleware(req('https://www.benched.au/cards?foo=1', 'www.benched.au'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://benched.au/cards?foo=1');
  });
  it('uses x-forwarded-host for the www redirect (App Hosting)', async () => {
    const r = new NextRequest('https://backend.example.run.app/shoes', { headers: { host: 'backend.example.run.app', 'x-forwarded-host': 'www.benched.au' } });
    const res = await middleware(r);
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://benched.au/shoes');
  });
});
