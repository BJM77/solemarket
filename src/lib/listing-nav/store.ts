'use client';

/**
 * Client store for the Previous/Next listing sequence: one sequence per browsing session
 * (sessionStorage), shared by the mobile bottom nav and the desktop listing header.
 */
import { useEffect, useState } from 'react';
import type { Product } from '@/lib/types';
import { type ListingNavEntry, collectListingLinks, listingIdFromPath } from './index';
import {
  type SequenceSource, type SequenceState, type SequenceNeighbours,
  createSequence, directSequence, extendSequence, extendSequenceBack, indexOf, isExhausted, isExhaustedBack, isSequenceState, neighboursIn,
} from './sequence';
import { fetchSequencePage, seedDirectNeighbors, loadListingProduct } from './fetch-page';
import { toNavEntry, contextFromProduct } from './listing';

export const LISTING_SEQUENCE_KEY = 'benched_listing_seq';

let state: SequenceState | null = null;
let loaded = false;
let inflight: Promise<void> | null = null;
let inflightBack: Promise<void> | null = null;
let failures = 0;
const listeners = new Set<() => void>();

function load(): SequenceState | null {
  if (typeof window === 'undefined') return null; // never share sequence state across server renders
  if (loaded) return state;
  loaded = true;
  try {
    const raw = sessionStorage.getItem(LISTING_SEQUENCE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    state = isSequenceState(parsed) ? parsed : null;
  } catch { state = null; }
  return state;
}

function save(next: SequenceState | null) {
  state = next;
  loaded = true;
  try {
    if (next) sessionStorage.setItem(LISTING_SEQUENCE_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(LISTING_SEQUENCE_KEY);
  } catch { /* storage blocked: keep it in memory */ }
  listeners.forEach((l) => l());
}

export function startSequence(opts: Parameters<typeof createSequence>[0]) {
  inflight = null;
  inflightBack = null;
  failures = 0;
  save(createSequence({ ...opts, origin: opts.origin || 'browse' }));
}

export function clearSequence() {
  inflight = null;
  inflightBack = null;
  failures = 0;
  save(null);
}

/**
 * Apply a server-seeded direct sequence unless the buyer already has a browse-grid
 * sequence that includes this listing (that order should win).
 */
export function adoptDirectSeed(seed: SequenceState) {
  const current = load();
  const id = seed.anchorId || seed.trail[0]?.id;
  if (current && current.origin !== 'direct' && id && indexOf(current, id) >= 0) return;
  // Already hydrated a direct trail for this listing (e.g. a second mount). Keep the longer one.
  if (current && current.origin === 'direct' && id && indexOf(current, id) >= 0 && current.trail.length >= seed.trail.length) return;
  inflight = null;
  inflightBack = null;
  failures = 0;
  save(seed);
}

/** Fetch one page of a source with the same rules as the browse grid (viewer: available only). */
async function fetchPage(source: SequenceSource, cursor: string | undefined, direction: 'forward' | 'back' = 'forward') {
  if (source.provider === 'external' && direction === 'forward') {
    const { searchProductsAction } = await import('@/app/actions/search/search');
    const params: any = { ...source.params, lastId: cursor, limit: 24, page: 2 };
    const res: { products?: Product[]; hasMore?: boolean; lastVisibleId?: string } = await searchProductsAction(params);
    const entries = (res.products || []).map((p) => toNavEntry(p)).filter(Boolean) as ListingNavEntry[];
    return { entries, nextCursor: res.hasMore ? res.lastVisibleId : undefined };
  }
  return fetchSequencePage(source, cursor, direction);
}

/** Make sure the listing after `id` is known (fetching more of the sequence if needed). */
function ensureNext(id: string) {
  const s = load();
  if (!s || inflight || failures > 3) return;
  const i = indexOf(s, id);
  if (i < 0 || s.trail[i + 1] || isExhausted(s)) return;
  const started = s;
  inflight = extendSequence(s, fetchPage, { want: 1 })
    .then((next) => { if (state === started || (state && indexOf(state, id) >= 0 && !neighboursIn(state, id)?.next && !isExhausted(state))) save(next); })
    .catch((e) => { failures += 1; console.warn('[listing-nav] could not load the next listing', e); })
    .finally(() => {
      inflight = null;
      listeners.forEach((l) => l());
    });
}

function ensurePrev(id: string) {
  const s = load();
  if (!s || inflightBack || failures > 3) return;
  const i = indexOf(s, id);
  if (i !== 0 || isExhaustedBack(s)) return;
  const started = s;
  inflightBack = extendSequenceBack(s, fetchPage, { want: 1 })
    .then((next) => { if (state === started || (state && indexOf(state, id) === 0 && !isExhaustedBack(next))) save(next); })
    .catch((e) => { failures += 1; console.warn('[listing-nav] could not load the previous listing', e); })
    .finally(() => {
      inflightBack = null;
      listeners.forEach((l) => l());
    });
}

async function hydrateDirect(id: string, pathname: string) {
  const s = load();
  if (!s || s.origin !== 'direct' || indexOf(s, id) < 0) return;
  // Already has neighbours on both sides, or both directions are exhausted.
  const n = neighboursIn(s, id);
  if (n && (n.prev || n.prevDone) && (n.next || n.done) && s.trail.length > 1) return;
  if (s.trail.length > 1 && (s.backPhase ?? 0) > 0) return;
  try {
    const product = await loadListingProduct(id);
    const entry = product ? toNavEntry({ ...product, status: (product as any).status || 'available' } as Product) : { id, url: pathname };
    const current = entry || { id, url: pathname };
    if (product && current.url === pathname) {
      // Prefer the canonical URL from the product when we have it.
      current.url = toNavEntry({ ...product, status: 'available', isDraft: false } as Product)?.url || pathname;
    }
    const seeded = await seedDirectNeighbors(current, product ? contextFromProduct(product) : undefined, s.returnHref);
    const latest = load();
    if (latest && latest.origin !== 'direct') return;
    if (latest && indexOf(latest, id) >= 0 && latest.trail.length > seeded.trail.length) return;
    save(seeded);
  } catch (e) {
    console.warn('[listing-nav] could not hydrate adjacent listings', e);
  }
}

export interface ListingSequenceView {
  prev: ListingNavEntry | null;
  next: ListingNavEntry | null;
  /** True when there is no next listing and nothing is left to page through. */
  done: boolean;
  prevDone: boolean;
  loading: boolean;
  returnHref: string;
}

/** Previous/Next for the listing at `pathname` (`id` = its listing id). */
export function useListingSequence(id: string | null, pathname: string | null): ListingSequenceView | null {
  const [, force] = useState(0);
  // sessionStorage only exists in the browser: render the server/hydration pass as "loading".
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  useEffect(() => {
    if (!id || !mounted) return;
    const s = load();
    // Not part of the current sequence (opened directly, shared link...): start from here.
    if (!s || indexOf(s, id) < 0) {
      failures = 0;
      save(directSequence({ id, url: pathname || `/product/${id}` }, s?.returnHref));
      void hydrateDirect(id, pathname || `/product/${id}`);
      return;
    }
    ensureNext(id);
    ensurePrev(id);
  });

  if (!id) return null;
  const s = mounted ? load() : null;
  const n: SequenceNeighbours | null = s ? neighboursIn(s, id) : null;
  if (!s || !n) return { prev: null, next: null, done: false, prevDone: false, loading: true, returnHref: '/browse' };
  const loading = (!n.next && !n.done) || (!n.prev && !n.prevDone);
  return { ...n, loading, returnHref: s.returnHref || '/browse' };
}

/** Context a browse grid publishes on its root element (`data-listing-ctx`). */
export interface GridListingContext {
  params: Record<string, any>;
  provider?: 'firestore' | 'external';
  /** Where the grid's query left off; null when the grid already shows every match. */
  cursor: string | null;
}

/**
 * When a listing tile is tapped, start a sequence from the list it came from:
 *  - a browse grid (`[data-listing-ctx]`): its loaded tiles, then the rest of its filtered query, then everything else;
 *  - any other list (nearest ancestor with 2+ listing links, e.g. a home-page rail): those tiles, then everything else;
 *  - a lone link: no context, the listing page starts a default sequence.
 * Taps on the Prev/Next controls themselves (`[data-listing-nav]`) keep the current sequence.
 */
export function captureListingClick(e: MouseEvent) {
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a) return;
  let path: string;
  try { path = new URL(a.href, window.location.origin).pathname; } catch { return; }
  if (!listingIdFromPath(path)) return;
  if (a.closest('[data-listing-nav]')) return;

  const onListingPage = !!listingIdFromPath(window.location.pathname);
  const returnHref = onListingPage ? (load()?.returnHref || '/browse') : `${window.location.pathname}${window.location.search}`;

  const gridEl = a.closest('[data-listing-ctx]') as HTMLElement | null;
  if (gridEl) {
    let ctx: GridListingContext | null = null;
    try { ctx = JSON.parse(gridEl.dataset.listingCtx || 'null'); } catch { ctx = null; }
    if (ctx && typeof ctx.params === 'object') {
      startSequence({ trail: collectListingLinks(gridEl), filter: ctx.params, provider: ctx.provider, cursor: ctx.cursor, returnHref });
      return;
    }
  }
  let node: HTMLElement | null = a.parentElement;
  while (node && node !== document.body) {
    const links = collectListingLinks(node);
    if (links.length >= 2) { startSequence({ trail: links, returnHref }); return; }
    node = node.parentElement;
  }
  clearSequence();
}
