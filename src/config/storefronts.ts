/**
 * Storefront configuration (multi-storefront Stage 1).
 *
 * One codebase and one Firestore serve several specialist storefronts.
 * The active storefront is chosen from the request hostname. Unknown hosts
 * (localhost, App Hosting preview URLs, benched.au itself) fall back to the
 * default storefront so existing behaviour is unchanged.
 */

import { isCoinListing } from '@/lib/coin-listings';
import { isTcgListing, type TcgListingFields } from '@/lib/tcg-listings';

export type StorefrontId = 'basketball' | 'coins' | 'pokemon' | 'seller';

export interface StorefrontConfig {
  id: StorefrontId;
  name: string;
  /** Hostnames (lowercase, no port) that load this storefront. */
  hosts: string[];
  /** Canonical origin used for SEO once the domain is live. */
  origin: string;
  tagline: string;
  seo: { title: string; description: string };
  colors: { primary: string; secondary: string };
  /** Listing categories shown on this storefront (matches product.category). */
  categories: string[];
  /** Seller portal: management only, never indexed. */
  isSellerPortal?: boolean;
  /**
   * Path on benched.au where this storefront lives until it moves to its own
   * domain (e.g. /coins). On the storefront's own host, "/" serves this path.
   */
  basePath: string;
  /** Not yet launched: pages still render the default storefront experience. */
  launched: boolean;
}

export const DEFAULT_STOREFRONT_ID: StorefrontId = 'basketball';

export const STOREFRONTS: Record<StorefrontId, StorefrontConfig> = {
  basketball: {
    id: 'basketball',
    basePath: '/',
    name: 'Benched',
    hosts: ['benched.au', 'www.benched.au'],
    origin: 'https://benched.au',
    tagline: 'Buy and sell basketball sneakers and cards',
    seo: {
      title: 'Benched | Basketball Cards & Sneakers Marketplace Australia',
      description: 'Buy and sell NBA trading cards, graded slabs, rookies and sneakers from Australian collectors. Pay by PayID or cash, in Perth or Australia-wide.',
    },
    colors: { primary: '#EA580C', secondary: '#374151' },
    categories: ['Collector Cards', 'Sneakers'],
    launched: true,
  },
  coins: {
    id: 'coins',
    basePath: '/coins',
    name: 'Benched Coins',
    // coins.localhost is for local testing only (browsers send *.localhost to this machine).
    hosts: ['coins.benched.au', 'coins.localhost'],
    origin: 'https://coins.benched.au',
    tagline: 'Coins and bullion from Australian collectors',
    seo: {
      title: 'Benched Coins | Coins & Bullion Marketplace Australia',
      description: 'Buy and sell Australian and world coins, gold and silver bullion, proof sets and banknotes. Pay by PayID or cash, in Perth or Australia-wide.',
    },
    colors: { primary: '#B8860B', secondary: '#1F2937' },
    categories: ['Coins', 'Bullion'],
    /**
     * false: the coins storefront is served at benched.au/coins and canonical URLs use that.
     * Flip to true only after coins.benched.au resolves to App Hosting; then canonicals,
     * the coins sitemap and benched.au/coins/... redirects move to coins.benched.au.
     */
    launched: false,
  },
  pokemon: {
    id: 'pokemon',
    basePath: '/pokemon',
    name: 'Benched Pokémon',
    // pokemon.localhost is for local testing only.
    hosts: ['pokemon.benched.au', 'pokemon.localhost'],
    origin: 'https://pokemon.benched.au',
    tagline: 'Pokémon and trading cards from Australian collectors',
    seo: {
      title: 'Benched Pokémon | Pokémon & TCG Marketplace Australia',
      description: 'Buy and sell Pokémon cards, graded slabs, sealed product and other trading card games from Australian collectors. Pay by PayID or cash.',
    },
    colors: { primary: '#DC2626', secondary: '#1E3A8A' },
    categories: ['Collector Cards'],
    /**
     * false: canonicals and the Pokémon sitemap stay on benched.au/pokemon. pokemon.benched.au
     * already serves the Pokémon storefront (middleware); flip to true once Firebase App Hosting
     * shows the domain as Connected.
     */
    launched: false,
  },
  seller: {
    id: 'seller',
    basePath: '/sellers',
    name: 'Benched Seller Hub',
    hosts: ['seller.benched.au'],
    origin: 'https://seller.benched.au',
    tagline: 'Manage and upload your listings across every Benched storefront',
    seo: {
      title: 'Benched Seller Hub',
      description: 'Seller tools for listing and managing basketball cards, sneakers and collectibles across Benched marketplaces in Australia.',
    },
    colors: { primary: '#EA580C', secondary: '#111827' },
    categories: [],
    isSellerPortal: true,
    launched: false,
  },
};

export const STOREFRONT_HEADER = 'x-storefront';

/** Normalise a Host header value: lowercase, strip port and trailing dot. */
export function normaliseHost(host: string | null | undefined): string {
  return (host || '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

export function resolveStorefrontId(host: string | null | undefined): StorefrontId {
  const h = normaliseHost(host);
  if (!h) return DEFAULT_STOREFRONT_ID;
  for (const sf of Object.values(STOREFRONTS)) {
    if (sf.hosts.includes(h)) return sf.id;
  }
  return DEFAULT_STOREFRONT_ID;
}

/** Determine the storefront for a listing based on its fields (category, title, specs, …). */
export function determineProductStorefrontId(product: TcgListingFields): StorefrontId {
  if (!product) return 'basketball';
  if (product.storefrontId === 'coins' || product.storefrontId === 'pokemon' || product.storefrontId === 'basketball') {
    return product.storefrontId;
  }
  // Coins stay on the coins storefront; TCG (Pokémon, Magic, Yu-Gi-Oh, …) goes to /pokemon.
  if (isCoinListing(product)) return 'coins';
  if (isTcgListing(product)) return 'pokemon';

  return 'basketball';
}

export function getStorefrontConfig(id: string | null | undefined): StorefrontConfig {
  return (id && (STOREFRONTS as Record<string, StorefrontConfig>)[id]) || STOREFRONTS[DEFAULT_STOREFRONT_ID];
}

export function resolveStorefront(host: string | null | undefined): StorefrontConfig {
  return STOREFRONTS[resolveStorefrontId(host)];
}

/**
 * For a storefront on its own host, the internal path its homepage maps to.
 * Returns null when no rewrite is needed (default storefront or non-root path).
 */
export function storefrontRootRewrite(host: string | null | undefined, pathname: string): string | null {
  if (pathname !== '/') return null;
  const sf = resolveStorefront(host);
  if (sf.id === DEFAULT_STOREFRONT_ID || sf.basePath === '/') return null;
  return sf.basePath;
}
