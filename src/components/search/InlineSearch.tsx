'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { Search, X, Loader2, Clock, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils/ui';
import { getProductUrl } from '@/lib/utils/url';
import {
  DEFAULT_FILTERS, PRICE_BUCKETS, SORT_OPTIONS, LruCache, buildBrowseHref, cacheKey, formatAud, pushRecent,
  rowDetail, searchIndex, sizeOptions, seeAllListingsLabel, type InlineFilters, type SearchCategory, type SearchLite, type SearchSort,
} from '@/lib/search/inline';
import {
  COIN_INLINE_TYPES, DEFAULT_COIN_INLINE_FILTERS, coinIndexMetals, coinInlineBrowseHref, coinInlineCacheKey, coinInlineSorts,
  searchCoinIndex, type CoinInlineFilters, type CoinInlineSort, type CoinSearchLite,
} from '@/lib/coins/search-lite';
import { PRICE_BUCKETS as COIN_PRICE_BUCKETS, type SpotMap } from '@/lib/coins/filters';
import { METAL_LABELS, type CoinMetal } from '@/lib/coins/facets';
import { getLoadedCoinIndex, getLoadedIndex, loadCoinSearchIndex, loadSearchIndex } from './search-index-client';

const DEBOUNCE_MS = 150;
const RESULT_LIMIT = 8;

const POPULAR_SEARCH_CHIPS: { label: string; query?: string; href?: string }[] = [
  { label: 'Wembanyama', query: 'Wembanyama' },
  { label: 'Jordan 1', query: 'Jordan 1' },
  { label: 'Kobe', query: 'Kobe' },
  { label: 'Prizm', query: 'Prizm' },
  { label: 'Under $25', href: '/cards?maxPrice=25' },
  { label: 'US 10', href: '/shoes?sizes=10' },
];

export function rowHref(row: SearchLite): string {
  if (row.kind === 'other') return `/product/${row.id}`;
  return getProductUrl({ id: row.id, title: row.title, category: row.kind === 'cards' ? 'Collector Cards' : 'Sneakers' });
}

/** Which site's search box this is: the basketball site, or Benched Coins (coins and bullion only). */
export type SearchStorefront = 'main' | 'coins';

type AnyRow = { id: string; title: string; price: number };
type FilterBarProps<F> = { filters: F; setFilters: React.Dispatch<React.SetStateAction<F>>; compact?: boolean; rows: any[] | null; query: string; spot: SpotMap | null };

/** Everything that differs between the basketball and coins search dropdowns. */
interface SearchEngine<F> {
  recentKey: string;
  placeholder: string;
  mobilePlaceholder: string;
  defaultFilters: F;
  getLoaded(): { rows: AnyRow[] | null; version: number; spot?: SpotMap | null };
  load(): Promise<unknown>;
  search(rows: any[], query: string, f: F, limit: number, spot: SpotMap | null): { rows: AnyRow[]; total: number };
  cacheKey(query: string, f: F): string;
  rowHref(row: any): string;
  rowDetail(row: any): string;
  browseHref(query: string, f: F): string;
  FilterBar: (p: FilterBarProps<F>) => React.ReactElement;
}

const chipCls = (active: boolean) => cn(
  'shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
  active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:border-primary/60'
);
const selectCls = 'h-7 shrink-0 rounded-full border border-border bg-background px-2 text-xs font-semibold text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function MainFilterBar({ filters, setFilters, compact, rows, query }: FilterBarProps<InlineFilters>) {
  const sizes = React.useMemo(
    () => (rows && filters.category === 'shoes' ? sizeOptions(rows as SearchLite[], query, filters) : []),
    [rows, query, filters]
  );
  const set = (patch: Partial<InlineFilters>) => setFilters((f) => {
    const next = { ...f, ...patch };
    if (next.category !== 'shoes') next.size = undefined;
    return next;
  });
  const chip = chipCls;
  const cats: { v: SearchCategory; l: string }[] = [{ v: 'all', l: 'All' }, { v: 'shoes', l: 'Shoes' }, { v: 'cards', l: 'Cards' }];

  return (
    <div className={cn('border-b border-border px-3 py-2', compact ? 'space-y-2' : 'flex flex-wrap items-center gap-2')} data-testid="inline-search-filters">
      <div className={cn('flex items-center gap-1.5', compact && 'overflow-x-auto no-scrollbar -mx-1 px-1')} role="group" aria-label="Category">
        {cats.map((c) => (
          <button key={c.v} type="button" className={chip(filters.category === c.v)} aria-pressed={filters.category === c.v} onClick={() => set({ category: c.v })}>
            {c.l}
          </button>
        ))}
        {compact && PRICE_BUCKETS.map((b) => (
          <button key={b.id} type="button" className={chip(filters.price === b.id)} aria-pressed={filters.price === b.id}
            onClick={() => set({ price: filters.price === b.id ? undefined : b.id })}>
            {b.label}
          </button>
        ))}
      </div>
      <div className={cn('flex items-center gap-1.5', !compact && 'ml-auto')}>
        {filters.category === 'shoes' && sizes.length > 0 && (
          <select aria-label="Size" className={selectCls} value={filters.size || ''} onChange={(e) => set({ size: e.target.value || undefined })}>
            <option value="">Any size</option>
            {sizes.map((z) => <option key={z} value={z}>US {z}</option>)}
          </select>
        )}
        {!compact && (
          <select aria-label="Price" className={selectCls} value={filters.price || ''} onChange={(e) => set({ price: e.target.value || undefined })}>
            <option value="">Any price</option>
            {PRICE_BUCKETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        )}
        <select aria-label="Sort" className={selectCls} value={filters.sort} onChange={(e) => set({ sort: e.target.value as SearchSort })}>
          {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  );
}

/** Benched Coins dropdown filters: type, metal, price and coin sorts (no sizes, players or brands). */
function CoinFilterBar({ filters, setFilters, compact, rows, spot }: FilterBarProps<CoinInlineFilters>) {
  const metals = React.useMemo(() => (rows ? coinIndexMetals(rows as CoinSearchLite[]) : []), [rows]);
  const sorts = React.useMemo(
    () => coinInlineSorts({ spot, anyFineWeight: !!rows?.some((r: CoinSearchLite) => r.fineOz) }),
    [rows, spot]
  );
  const set = (patch: Partial<CoinInlineFilters>) => setFilters((f) => ({ ...f, ...patch }));
  return (
    <div className={cn('border-b border-border px-3 py-2', compact ? 'space-y-2' : 'flex flex-wrap items-center gap-2')} data-testid="inline-search-filters">
      <div className={cn('flex items-center gap-1.5', compact && 'overflow-x-auto no-scrollbar -mx-1 px-1')} role="group" aria-label="Type">
        {COIN_INLINE_TYPES.map((c) => (
          <button key={c.v} type="button" className={chipCls(filters.type === c.v)} aria-pressed={filters.type === c.v} onClick={() => set({ type: c.v })}>
            {c.l}
          </button>
        ))}
        {compact && COIN_PRICE_BUCKETS.map((b) => (
          <button key={b.id} type="button" className={chipCls(filters.price === b.id)} aria-pressed={filters.price === b.id}
            onClick={() => set({ price: filters.price === b.id ? undefined : b.id })}>
            {b.label}
          </button>
        ))}
      </div>
      <div className={cn('flex flex-wrap items-center gap-1.5', !compact && 'ml-auto')}>
        {metals.length > 0 && (
          <select aria-label="Metal" className={selectCls} value={filters.metal || ''} onChange={(e) => set({ metal: (e.target.value || undefined) as CoinMetal | undefined })}>
            <option value="">Any metal</option>
            {metals.map((m) => <option key={m} value={m}>{m === 'base' ? 'Base metal' : METAL_LABELS[m]}</option>)}
          </select>
        )}
        {!compact && (
          <select aria-label="Price" className={selectCls} value={filters.price || ''} onChange={(e) => set({ price: e.target.value || undefined })}>
            <option value="">Any price</option>
            {COIN_PRICE_BUCKETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        )}
        <select aria-label="Sort" className={selectCls} value={sorts.some((o) => o.value === filters.sort) ? filters.sort : 'relevance'} onChange={(e) => set({ sort: e.target.value as CoinInlineSort })}>
          {sorts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  );
}

const MAIN_ENGINE: SearchEngine<InlineFilters> = {
  recentKey: 'benched_recent_searches_v1',
  placeholder: 'Find It Here',
  mobilePlaceholder: 'Search shoes and cards',
  defaultFilters: DEFAULT_FILTERS,
  getLoaded: getLoadedIndex,
  load: loadSearchIndex,
  search: (rows, q, f, limit) => searchIndex(rows as SearchLite[], q, f, limit),
  cacheKey,
  rowHref,
  rowDetail,
  browseHref: buildBrowseHref,
  FilterBar: MainFilterBar,
};

const COINS_ENGINE: SearchEngine<CoinInlineFilters> = {
  recentKey: 'benched_coins_recent_searches_v1',
  placeholder: 'Search coins & bullion',
  mobilePlaceholder: 'Search coins, bullion, banknotes',
  defaultFilters: DEFAULT_COIN_INLINE_FILTERS,
  getLoaded: getLoadedCoinIndex,
  load: loadCoinSearchIndex,
  search: (rows, q, f, limit, spot) => {
    // A spot-price sort with no spot prices falls back to best match.
    const usable = coinInlineSorts({ spot, anyFineWeight: rows.some((r: CoinSearchLite) => r.fineOz) }).some((o) => o.value === f.sort);
    return searchCoinIndex(rows as CoinSearchLite[], q, usable ? f : { ...f, sort: 'relevance' }, spot, limit);
  },
  cacheKey: coinInlineCacheKey,
  rowHref: (row: CoinSearchLite) => row.url,
  rowDetail: (row: CoinSearchLite) => row.detail || '',
  browseHref: coinInlineBrowseHref,
  FilterBar: CoinFilterBar,
};

const ENGINES: Record<SearchStorefront, SearchEngine<any>> = { main: MAIN_ENGINE, coins: COINS_ENGINE };
const resultCaches: Record<SearchStorefront, { cache: LruCache<{ rows: AnyRow[]; total: number }>; version: number }> = {
  main: { cache: new LruCache(40), version: -1 },
  coins: { cache: new LruCache(40), version: -1 },
};

function readRecent(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 5) : []; } catch { return []; }
}
function saveRecent(key: string, q: string) {
  try { localStorage.setItem(key, JSON.stringify(pushRecent(readRecent(key), q))); } catch { /* ignore */ }
}

/** State + results for one search box. Results are computed locally from the lite index. */
function useInlineSearch(open: boolean, storefront: SearchStorefront) {
  const engine = ENGINES[storefront];
  const rc = resultCaches[storefront];
  const [query, setQuery] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  const [filters, setFilters] = React.useState<any>(engine.defaultFilters);
  const [index, setIndex] = React.useState<{ rows: AnyRow[] | null; version: number; spot?: SpotMap | null }>({ rows: null, version: 0 });
  const [loadError, setLoadError] = React.useState(false);

  const ensureIndex = React.useCallback(() => {
    const now = engine.getLoaded();
    if (now.rows) { setIndex(now); return; }
    let alive = true;
    engine.load()
      .then(() => { if (alive) { setIndex(engine.getLoaded()); setLoadError(false); } })
      .catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [engine]);

  React.useEffect(() => { if (open) return ensureIndex(); }, [open, ensureIndex]);

  React.useEffect(() => {
    if (query === debounced) return;
    // Cached queries (and clearing the box) answer immediately; new ones wait for typing to settle.
    if (!query.trim() || rc.cache.get(engine.cacheKey(query, filters))) { setDebounced(query); return; }
    const t = setTimeout(() => setDebounced(query), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, debounced, filters, engine, rc]);

  const spot = index.spot ?? null;
  const result = React.useMemo<{ rows: AnyRow[]; total: number } | null>(() => {
    if (!index.rows || !debounced.trim()) return null;
    if (rc.version !== index.version) { rc.cache.clear(); rc.version = index.version; }
    const key = engine.cacheKey(debounced, filters);
    const hit = rc.cache.get(key);
    if (hit) return hit;
    const r = engine.search(index.rows, debounced, filters, RESULT_LIMIT, spot);
    rc.cache.set(key, r);
    return r;
  }, [index, debounced, filters, engine, rc, spot]);

  return {
    engine, query, setQuery, debounced, filters, setFilters, result, ensureIndex, rows: index.rows, spot,
    loading: !index.rows && !loadError, loadError, indexReady: !!index.rows,
  };
}

type SearchState = ReturnType<typeof useInlineSearch>;

function FilterBar({ s, compact }: { s: SearchState; compact?: boolean }) {
  const Bar = s.engine.FilterBar;
  return <Bar filters={s.filters} setFilters={s.setFilters} compact={compact} rows={s.rows} query={s.debounced} spot={s.spot} />;
}

interface PanelProps {
  s: SearchState;
  listboxId: string;
  activeIndex: number;
  setActiveIndex: (i: number) => void;
  recent: string[];
  onPick: (href: string, q?: string) => void;
  onRecent: (q: string) => void;
  compact?: boolean;
  className?: string;
}

function ResultsPanel({ s, listboxId, activeIndex, setActiveIndex, recent, onPick, onRecent, compact, className }: PanelProps) {
  const router = useRouter();
  const hasQuery = !!s.query.trim();
  const rows = s.result?.rows ?? [];
  const total = s.result?.total ?? 0;
  const browseHref = s.engine.browseHref(s.query, s.filters);
  // Keep focus in the input when clicking rows/chips (native selects still need their own focus).
  const keep = (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('select')) e.preventDefault(); };

  return (
    <div className={cn('flex flex-col overflow-hidden bg-background', className)} onMouseDown={keep}>
      {hasQuery && <FilterBar s={s} compact={compact} />}
      <ul id={listboxId} role="listbox" aria-label="Search results" className="flex-1 overflow-y-auto overscroll-contain py-1">
        {!hasQuery && (
          <li className="px-4 py-2.5 border-b border-border/60" role="presentation">
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
              Popular Searches
            </p>
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_SEARCH_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    if (chip.href) {
                      onPick(chip.href);
                    } else if (chip.query) {
                      onRecent(chip.query);
                    }
                  }}
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-semibold text-foreground hover:border-primary/60 hover:bg-primary/10 hover:text-primary transition-colors"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </li>
        )}
        {!hasQuery && recent.map((q, i) => (
          <li key={q} id={`${listboxId}-opt-${i}`} role="option" aria-selected={activeIndex === i}
            onMouseEnter={() => setActiveIndex(i)} onClick={() => onRecent(q)}
            className={cn('flex cursor-pointer items-center gap-2 px-4 py-2 text-sm', activeIndex === i && 'bg-primary/10')}>
            <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{q}</span>
          </li>
        ))}
        {hasQuery && rows.map((row, i) => {
          const href = s.engine.rowHref(row);
          const detail = s.engine.rowDetail(row);
          return (
            <li key={row.id} id={`${listboxId}-opt-${i}`} role="option" aria-selected={activeIndex === i}
              onMouseEnter={() => { setActiveIndex(i); router.prefetch(href); }}
              onClick={() => onPick(href, s.query)}
              data-testid="inline-search-result"
              className={cn('flex cursor-pointer items-center gap-3 px-4 py-2', activeIndex === i && 'bg-primary/10')}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{row.title}</p>
                {detail && <p className="truncate text-[11px] text-muted-foreground">{detail}</p>}
              </div>
              <span className="shrink-0 text-sm font-bold text-foreground tabular-nums">{formatAud(row.price)}</span>
            </li>
          );
        })}
        {hasQuery && (
          <li id={`${listboxId}-opt-${rows.length}`} role="option" aria-selected={activeIndex === rows.length}
            onMouseEnter={() => setActiveIndex(rows.length)} onClick={() => onPick(browseHref, s.query)}
            data-testid="inline-search-see-all"
            className={cn('flex cursor-pointer items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-sm font-semibold text-primary', activeIndex === rows.length && 'bg-primary/10')}>
            <span>
              {s.loading ? 'Searching…'
                : s.result && total > 0 ? seeAllListingsLabel(total, s.query)
                : s.result ? seeAllListingsLabel(0, s.query)
                : `Search all listings for “${s.query.trim()}”`}
            </span>
            {s.loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          </li>
        )}
      </ul>
    </div>
  );
}

/** Shared keyboard + navigation behaviour for both layouts. */
function useSearchController(onClose: () => void, storefront: SearchStorefront = 'main') {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const s = useInlineSearch(open, storefront);
  const recentKey = s.engine.recentKey;
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [recent, setRecent] = React.useState<string[]>([]);
  const listboxId = React.useId().replace(/:/g, '') + '-listbox';

  React.useEffect(() => { if (open) setRecent(readRecent(recentKey)); }, [open, recentKey]);
  React.useEffect(() => { setActiveIndex(-1); }, [s.debounced, s.filters]);

  const close = React.useCallback(() => { setOpen(false); setActiveIndex(-1); onClose(); }, [onClose]);

  const go = React.useCallback((href: string, q?: string) => {
    if (q?.trim()) {
      saveRecent(recentKey, q);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('benched:search', { detail: q.trim() }));
      }
    }
    close();
    router.push(href);
  }, [close, router, recentKey]);

  const hasQuery = !!s.query.trim();
  const optionCount = hasQuery ? (s.result?.rows.length ?? 0) + 1 : recent.length;

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      if (optionCount) setActiveIndex((activeIndex + 1) % optionCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (optionCount) setActiveIndex(activeIndex <= 0 ? optionCount - 1 : activeIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!hasQuery) {
        if (activeIndex >= 0 && recent[activeIndex]) s.setQuery(recent[activeIndex]);
        return;
      }
      const rows = s.result?.rows ?? [];
      if (activeIndex >= 0 && activeIndex < rows.length) go(s.engine.rowHref(rows[activeIndex]), s.query);
      else go(s.engine.browseHref(s.query, s.filters), s.query);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (s.query && !open) s.setQuery('');
      close();
      (e.target as HTMLInputElement).blur();
    }
  };

  const activeId = activeIndex >= 0 && activeIndex < optionCount ? `${listboxId}-opt-${activeIndex}` : undefined;
  const comboProps = {
    role: 'combobox' as const,
    'aria-expanded': open,
    'aria-controls': listboxId,
    'aria-autocomplete': 'list' as const,
    'aria-activedescendant': open ? activeId : undefined,
    autoComplete: 'off',
    spellCheck: false,
    enterKeyHint: 'search' as const,
  };

  const panelProps: Omit<PanelProps, 'compact' | 'className'> = {
    s, listboxId, activeIndex, setActiveIndex, recent,
    onPick: go,
    onRecent: (q) => s.setQuery(q),
  };

  return { open, setOpen, s, close, onKeyDown, comboProps, panelProps, hasQuery, recent };
}

function useCloseOnRouteChange(close: () => void) {
  const pathname = usePathname();
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) { first.current = false; return; }
    close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
}

function useGlobalShortcut(handler: () => void) {
  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key?.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handler(); }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [handler]);
}

const inputCls = 'h-10 w-full rounded-md border border-transparent bg-muted/60 pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus:border-primary/50 focus:bg-background focus:outline-none';

/** Desktop: the header bar itself; results drop down directly below it over a dimmed page. */
export function DesktopInlineSearch({ className, storefront = 'main' }: { className?: string; storefront?: SearchStorefront }) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const noop = React.useCallback(() => {}, []);
  const c = useSearchController(noop, storefront);
  const { open, setOpen, s, close } = c;
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  useCloseOnRouteChange(close);
  useGlobalShortcut(React.useCallback(() => {
    const el = inputRef.current;
    if (el && el.offsetParent !== null) { el.focus(); el.select(); setOpen(true); }
  }, [setOpen]));

  const showPanel = open;
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, close]);

  return (
    <div ref={rootRef} className={cn('relative', className)} data-testid="inline-search-desktop">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        placeholder={c.s.engine.placeholder}
        aria-label={storefront === 'coins' ? 'Search coins and bullion' : 'Search listings'}
        className={cn(inputCls, '[&::-webkit-search-cancel-button]:hidden')}
        value={s.query}
        onChange={(e) => { s.setQuery(e.target.value); setOpen(true); }}
        onFocus={() => { setOpen(true); s.ensureIndex(); }}
        onPointerEnter={() => { void c.s.engine.load().catch(() => {}); }}
        onKeyDown={c.onKeyDown}
        {...{ ...c.comboProps, 'aria-expanded': showPanel }}
      />
      {s.query ? (
        <button type="button" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { s.setQuery(''); inputRef.current?.focus(); }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded border border-border bg-muted/60 px-1.5 font-mono text-[10px] font-medium text-muted-foreground xl:inline-flex">
          <span className="text-xs">⌘</span>K
        </kbd>
      )}
      {showPanel && (
        <ResultsPanel
          {...c.panelProps}
          className="absolute left-0 top-[calc(100%+6px)] z-50 max-h-[min(70vh,560px)] w-[max(100%,560px)] rounded-xl border border-border shadow-2xl animate-in fade-in-0 slide-in-from-top-1 duration-150"
        />
      )}
      {mounted && showPanel && createPortal(
        <div aria-hidden="true" data-testid="inline-search-backdrop" onClick={() => { close(); inputRef.current?.blur(); }}
          className="fixed inset-0 z-30 bg-black/40 animate-in fade-in-0 duration-150" />,
        document.body
      )}
    </div>
  );
}

/** Mobile: tapping the bar expands it to full width; results fill the screen below it. */
export function MobileInlineSearch({ className, storefront = 'main' }: { className?: string; storefront?: SearchStorefront }) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const noop = React.useCallback(() => {}, []);
  const c = useSearchController(noop, storefront);
  const { open, setOpen, s, close } = c;
  useCloseOnRouteChange(close);
  useGlobalShortcut(React.useCallback(() => {
    if (triggerRef.current && triggerRef.current.offsetParent !== null) setOpen(true);
  }, [setOpen]));

  React.useEffect(() => {
    if (!open) return;
    s.ensureIndex();
    const t = requestAnimationFrame(() => inputRef.current?.focus());
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { cancelAnimationFrame(t); document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        onTouchStart={() => { void c.s.engine.load().catch(() => {}); }}
        aria-label={storefront === 'coins' ? 'Search coins and bullion' : 'Search listings'}
        data-testid="inline-search-mobile-trigger"
        className={cn('relative flex h-10 w-full items-center rounded-md bg-muted/60 pl-10 pr-3 text-left text-xs text-muted-foreground', className)}
      >
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" aria-hidden="true" />
        <span className="truncate">{s.query || s.engine.placeholder}</span>
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[70] flex flex-col bg-background animate-in fade-in-0 duration-150" data-testid="inline-search-mobile">
          <div className="flex items-center gap-2 border-b border-border px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                placeholder={s.engine.mobilePlaceholder}
                aria-label={storefront === 'coins' ? 'Search coins and bullion' : 'Search listings'}
                className={cn(inputCls, 'h-11 text-base [&::-webkit-search-cancel-button]:hidden')}
                value={s.query}
                onChange={(e) => s.setQuery(e.target.value)}
                onKeyDown={c.onKeyDown}
                {...c.comboProps}
              />
              {s.query && (
                <button type="button" aria-label="Clear search" onClick={() => { s.setQuery(''); inputRef.current?.focus(); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button type="button" onClick={close} className="shrink-0 px-1 text-sm font-semibold text-primary">Cancel</button>
          </div>
          <ResultsPanel {...c.panelProps} compact className="flex-1" />
        </div>,
        document.body
      )}
    </>
  );
}
