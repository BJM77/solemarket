/**
 * Pure Previous/Next sequencing for listing pages.
 *
 * A sequence is a trail of listings in the order a buyer will step through them:
 *   1. the listings they were browsing (the grid they tapped, same order), then
 *   2. every other listing matching that grid's filters (paging the same query), then
 *   3. the rest of that category, then every remaining listing on the site (newest first),
 * never repeating a listing. Previous walks back along the trail.
 *
 * A listing opened with no browse context (a shared link, a refresh, a lone tile)
 * instead sits in its place in the default newest-first order: same sub-category,
 * then the rest of the category, then the rest of the site. Previous and Next are
 * the adjacent ads in that order, not a jump back to the top of the feed.
 */
import type { ListingNavEntry } from './index';
import { CATEGORY_TRADING_CARDS, CATEGORY_SNEAKERS } from '@/lib/constants/marketplace';

/** One query to page through. `provider: 'external'` = the browse grid's search adapter. */
export interface SequenceSource {
  params: Record<string, any>;
  provider?: 'firestore' | 'external';
}

export interface SequenceState {
  v: 1;
  /** Listings in step order; ids are unique. */
  trail: ListingNavEntry[];
  /** Queries still to page through, in order (filtered first, then the remainder). */
  sources: SequenceSource[];
  /** Index into `sources` currently being paged; `>= sources.length` once everything is exhausted. */
  phase: number;
  /** Paging cursor for `sources[phase]` (undefined = start from the top). */
  cursor?: string;
  /** Where "Back to browse" should go. */
  returnHref?: string;
  /** `direct` = opened without a browse grid; Previous/Next are adjacent in category then site-wide. */
  origin?: 'direct' | 'browse';
  /** The listing the direct sequence was opened on; used as the cursor when a source is exhausted. */
  anchorId?: string;
  /** Backward paging index into `sources`; `>= sources.length` once there is nothing older (newer in time) to prepend. */
  backPhase?: number;
  /** Paging cursor for backward fetches on `sources[backPhase]`. */
  backCursor?: string;
}

export type PageFetcher = (
  source: SequenceSource,
  cursor: string | undefined,
  direction?: 'forward' | 'back',
) => Promise<{ entries: ListingNavEntry[]; nextCursor?: string }>;

/** Keys that describe paging/presentation, not which listings match. */
const NON_FILTER_KEYS = new Set(['lastId', 'page', 'limit', 'view', 'countOnly', 'status']);

export function cleanFilterParams(params: Record<string, any> | null | undefined): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (NON_FILTER_KEYS.has(k) || v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}

const POKEMON_RE = /pok[eé]mon/i;
const COIN_RE = /coin|bullion/i;

/**
 * The "everything else" query once a filtered grid is exhausted. Main-site grids fall back to the
 * main-site feed (newest first; Pokémon and coins stay hidden by the feed itself). A Pokémon or coin
 * grid stays inside its own section.
 */
export function remainderParams(filter: Record<string, any> = {}): Record<string, any> {
  const base: Record<string, any> = { sort: 'createdAt-desc' };
  // Benched Coins grids continue through coins and bullion only, never the basketball feed.
  if (filter.coinsOnly === true || filter.coinsOnly === 'true') return { ...base, coinsOnly: true };
  if (filter.tcgOnly === true || filter.tcgOnly === 'true') {
    if (filter.category) base.category = filter.category;
    if (filter.subCategory) base.subCategory = filter.subCategory;
    base.tcgOnly = true;
    return base;
  }
  const sub = String(filter.subCategory || '');
  const brand = String(filter.brand || '');
  const cat = String(filter.category || '');
  if (POKEMON_RE.test(sub) || POKEMON_RE.test(brand)) {
    if (filter.category) base.category = filter.category;
    base.subCategory = filter.subCategory || filter.brand;
  } else if (COIN_RE.test(cat)) {
    base.category = filter.category;
  }
  return base;
}

function sameSource(a: SequenceSource, b: SequenceSource): boolean {
  const norm = (s: SequenceSource) => JSON.stringify({ p: s.provider || 'firestore', q: Object.keys(s.params).sort().map((k) => [k, s.params[k]]) });
  return norm(a) === norm(b);
}

function uniqueEntries(entries: ListingNavEntry[]): ListingNavEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => e && e.id && !seen.has(e.id) && (seen.add(e.id), true));
}

export interface DirectListingContext {
  category?: string;
  subCategory?: string;
  coinsOnly?: boolean;
  tcgOnly?: boolean;
}

/** Infer a direct-open context from the listing URL when the product itself has not been loaded yet. */
export function contextFromListingUrl(url: string | null | undefined): DirectListingContext {
  const path = String(url || '').split('?')[0];
  if (/^\/coins(\/|$)/.test(path)) return { coinsOnly: true };
  if (/^\/pokemon(\/|$)/.test(path)) return { tcgOnly: true, category: CATEGORY_TRADING_CARDS };
  if (/^\/cards(\/|$)/.test(path)) return { category: CATEGORY_TRADING_CARDS };
  if (/^\/shoes(\/|$)/.test(path)) return { category: CATEGORY_SNEAKERS };
  return {};
}

export function filterFromDirectContext(ctx: DirectListingContext = {}): Record<string, any> {
  if (ctx.coinsOnly) return { coinsOnly: true, sort: 'createdAt-desc' };
  const f: Record<string, any> = { sort: 'createdAt-desc' };
  if (ctx.tcgOnly) f.tcgOnly = true;
  if (ctx.category) f.category = ctx.category;
  if (ctx.subCategory) f.subCategory = ctx.subCategory;
  return f;
}

export function defaultReturnHref(ctx: DirectListingContext = {}, url?: string): string {
  if (ctx.coinsOnly || /^\/coins(\/|$)/.test(url || '')) return '/coins/browse';
  if (ctx.tcgOnly || /^\/pokemon(\/|$)/.test(url || '')) return '/pokemon';
  return '/browse';
}

/**
 * Build a sequence. `trail` is what the buyer could already see (the grid they tapped, in order),
 * `filter` the grid's filters (omit for plain lists, e.g. home-page rails), `cursor` where the grid's
 * query left off (null = the grid already holds every match).
 */
export function createSequence(opts: {
  trail: ListingNavEntry[];
  filter?: Record<string, any> | null;
  provider?: 'firestore' | 'external';
  cursor?: string | null;
  returnHref?: string;
  origin?: 'direct' | 'browse';
  anchorId?: string;
}): SequenceState {
  const trail = uniqueEntries(opts.trail);
  const sources: SequenceSource[] = [];
  let phase = 0;
  let cursor: string | undefined;
  const remainder: SequenceSource = { params: remainderParams(opts.filter ? cleanFilterParams(opts.filter) : {}), provider: 'firestore' };
  if (opts.filter) {
    const filtered: SequenceSource = { params: cleanFilterParams(opts.filter), provider: opts.provider || 'firestore' };
    if (!filtered.params.sort) filtered.params.sort = 'createdAt-desc';
    sources.push(filtered);
    if (opts.cursor === null) phase = 1; // the grid already showed every match
    else cursor = opts.cursor || undefined;
    // Then the rest of the same category (e.g. more sneakers), then everything else.
    const sameCategory: SequenceSource = { params: { ...remainder.params, category: filtered.params.category }, provider: 'firestore' };
    if (filtered.params.category && !remainder.params.category && !sameSource(filtered, sameCategory)) sources.push(sameCategory);
    // A grid that is already the default feed has no separate remainder.
    if (!sameSource(filtered, remainder)) sources.push(remainder);
  } else {
    sources.push(remainder);
  }
  const origin = opts.origin || 'browse';
  const backDone = origin !== 'direct';
  return {
    v: 1,
    trail,
    sources,
    phase,
    cursor,
    returnHref: opts.returnHref,
    origin,
    anchorId: opts.anchorId,
    backPhase: backDone ? sources.length : 0,
    backCursor: backDone ? undefined : (opts.anchorId || trail[0]?.id),
  };
}

/**
 * A listing opened with no browse context: the current listing, then the adjacent
 * ads in the same section (sub-category, then category, then the rest of the site).
 * A Benched Coins listing (/coins/...) continues through the coins storefront instead.
 */
export function directSequence(current: ListingNavEntry, returnHref?: string, ctx?: DirectListingContext): SequenceState {
  const merged: DirectListingContext = { ...contextFromListingUrl(current.url), ...ctx };
  const href = returnHref || defaultReturnHref(merged, current.url);
  if (merged.coinsOnly) {
    return createSequence({
      trail: [current],
      filter: { coinsOnly: true },
      cursor: current.id,
      returnHref: href,
      origin: 'direct',
      anchorId: current.id,
    });
  }
  return createSequence({
    trail: [current],
    filter: filterFromDirectContext(merged),
    cursor: current.id,
    returnHref: href,
    origin: 'direct',
    anchorId: current.id,
  });
}

export function isExhausted(state: SequenceState): boolean {
  return state.phase >= state.sources.length;
}

export function isExhaustedBack(state: SequenceState): boolean {
  const phase = state.backPhase;
  if (typeof phase !== 'number') return state.origin !== 'direct';
  return phase >= state.sources.length;
}

export function indexOf(state: SequenceState, id: string): number {
  return state.trail.findIndex((e) => e.id === id);
}

export interface SequenceNeighbours {
  prev: ListingNavEntry | null;
  next: ListingNavEntry | null;
  /** True when there is no next listing and nothing is left to page through. */
  done: boolean;
  /** True when there is no previous listing and nothing is left to prepend. */
  prevDone: boolean;
}

export function neighboursIn(state: SequenceState, id: string): SequenceNeighbours | null {
  const i = indexOf(state, id);
  if (i < 0) return null;
  const next = state.trail[i + 1] ?? null;
  return {
    prev: state.trail[i - 1] ?? null,
    next,
    done: !next && isExhausted(state),
    prevDone: i === 0 && isExhaustedBack(state),
  };
}

function nextSourceCursor(state: SequenceState): string | undefined {
  return state.origin === 'direct' ? state.anchorId : undefined;
}

/**
 * Page through the remaining queries until at least `want` new listings have been appended
 * (or everything is exhausted / `maxPages` fetched). Never appends a listing already in the trail.
 * Pages that come back empty (in-memory filters dropped every doc) are skipped, not treated as the end.
 */
export async function extendSequence(state: SequenceState, fetchPage: PageFetcher, opts: { want?: number; maxPages?: number } = {}): Promise<SequenceState> {
  const want = Math.max(1, opts.want ?? 1);
  const maxPages = Math.max(1, opts.maxPages ?? 40);
  const trail = [...state.trail];
  const seen = new Set(trail.map((e) => e.id));
  let { phase, cursor } = state;
  let added = 0;
  let pages = 0;
  while (phase < state.sources.length && added < want && pages < maxPages) {
    pages += 1;
    const { entries, nextCursor } = await fetchPage(state.sources[phase], cursor, 'forward');
    for (const e of entries || []) {
      if (!e?.id || seen.has(e.id)) continue;
      seen.add(e.id);
      trail.push(e);
      added += 1;
    }
    // Guard against a cursor that doesn't move (would loop forever).
    if (nextCursor && nextCursor !== cursor) cursor = nextCursor;
    else { phase += 1; cursor = nextSourceCursor(state); }
  }
  return { ...state, trail, phase, cursor };
}

/**
 * Page backward (toward newer listings in the default newest-first order) and prepend
 * to the trail, so Previous works when a listing was opened with no browse context.
 */
export async function extendSequenceBack(state: SequenceState, fetchPage: PageFetcher, opts: { want?: number; maxPages?: number } = {}): Promise<SequenceState> {
  const want = Math.max(1, opts.want ?? 1);
  const maxPages = Math.max(1, opts.maxPages ?? 40);
  const trail = [...state.trail];
  const seen = new Set(trail.map((e) => e.id));
  let phase = state.backPhase ?? (state.origin === 'direct' ? 0 : state.sources.length);
  let cursor = state.backCursor;
  let added = 0;
  let pages = 0;
  while (phase < state.sources.length && added < want && pages < maxPages) {
    pages += 1;
    const { entries, nextCursor } = await fetchPage(state.sources[phase], cursor, 'back');
    const fresh: ListingNavEntry[] = [];
    for (const e of entries || []) {
      if (!e?.id || seen.has(e.id)) continue;
      seen.add(e.id);
      fresh.push(e);
      added += 1;
    }
    if (fresh.length) trail.unshift(...fresh);
    if (nextCursor && nextCursor !== cursor) cursor = nextCursor;
    else { phase += 1; cursor = nextSourceCursor(state); }
  }
  return { ...state, trail, backPhase: phase, backCursor: cursor };
}

/** Merge a forward extension and a backward extension of the same direct sequence. */
export function mergeDirectionalExtensions(
  base: SequenceState,
  backward: SequenceState,
  forward: SequenceState,
  currentId: string,
): SequenceState {
  const before: ListingNavEntry[] = [];
  const after: ListingNavEntry[] = [];
  const seen = new Set<string>([currentId]);
  const current =
    base.trail.find((e) => e.id === currentId)
    || backward.trail.find((e) => e.id === currentId)
    || forward.trail.find((e) => e.id === currentId);
  if (!current) return base;
  const takeBefore = (list: ListingNavEntry[]) => {
    const ci = list.findIndex((e) => e.id === currentId);
    if (ci < 0) return;
    for (let i = 0; i < ci; i++) {
      const e = list[i];
      if (!e?.id || seen.has(e.id)) continue;
      seen.add(e.id);
      before.push(e);
    }
  };
  const takeAfter = (list: ListingNavEntry[]) => {
    const ci = list.findIndex((e) => e.id === currentId);
    if (ci < 0) return;
    for (let i = ci + 1; i < list.length; i++) {
      const e = list[i];
      if (!e?.id || seen.has(e.id)) continue;
      seen.add(e.id);
      after.push(e);
    }
  };
  takeBefore(backward.trail);
  takeAfter(forward.trail);
  return {
    ...base,
    trail: [...before, current, ...after],
    phase: forward.phase,
    cursor: forward.cursor,
    backPhase: backward.backPhase,
    backCursor: backward.backCursor,
  };
}

export function isSequenceState(x: any): x is SequenceState {
  return !!x && x.v === 1 && Array.isArray(x.trail) && Array.isArray(x.sources) && typeof x.phase === 'number'
    && x.trail.every((e: any) => e && typeof e.id === 'string' && typeof e.url === 'string');
}
