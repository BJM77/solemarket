/**
 * Player and set landing pages (/players/{slug}, /sets/{slug}).
 *
 * Everything here is derived from Benched's own listings (live listings plus listings that sold on
 * Benched). Nothing is looked up elsewhere and nothing is invented: a player or set only exists
 * when a listing's own fields or title name it. Pure helpers (unit tested); the Firestore reads
 * are in card-entities.server.ts.
 *
 * Thin pages are never indexed: a page needs at least MIN_ENTITY_ITEMS live-or-sold listings to
 * be indexable and to appear in the sitemap and in internal links.
 */
import type { Product } from '@/lib/types';
import { toSearchLite } from '@/lib/search/inline';

/** A page is only indexable (and linked, and in the sitemap) with this many live + sold listings. */
export const MIN_ENTITY_ITEMS = 3;

export type EntityKind = 'player' | 'set';

export type CardSale = {
  id: string;
  title: string;
  price: number;
  /** ms since epoch */
  soldAtMs: number;
};

export type CardEntity = {
  kind: EntityKind;
  slug: string;
  name: string;
  live: Product[];
  sold: CardSale[];
};

/** URL-safe slug: no accents or apostrophes, lower-case, single dashes. */
export function slugify(input: string): string {
  return String(input ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** True for a slug we would ever generate (guards the route param before any lookup). */
export function isValidEntitySlug(slug: unknown): slug is string {
  return typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 80;
}

// ---------------------------------------------------------------------------
// Title vocabulary
// ---------------------------------------------------------------------------

const YEAR_RE = /^((?:19|20)\d{2})(?:[-/](\d{2}|(?:19|20)\d{2}))?$/;

/** Card makers as they appear at the start of a title (longest phrases first when matching). */
const BRANDS = ['Upper Deck', 'Panini', 'Topps', 'Fleer', 'Bowman', 'Skybox', 'Hoops', 'Score', 'Leaf', 'Sage', 'Futera'];
/** Makers whose name is also the product line ("1986-87 Fleer"). */
const SELF_SET_BRANDS = new Set(['Fleer', 'Skybox', 'Hoops', 'Score', 'Upper Deck']);

/** Product lines (the set name after the maker). Longer phrases are tried first. */
const SET_LINES = [
  'Donruss Optic', 'Contenders Optic', 'Prizm Draft Picks', 'National Treasures', 'Crown Royale', 'Stadium Club',
  'SP Authentic', 'Court Kings', '8-Bit Ballers', 'Hoops Premium Stock', 'Flawless', 'Immaculate', 'Obsidian',
  'Prizm', 'Donruss', 'Optic', 'Phoenix', 'Revolution', 'Hoops', 'Contenders', 'Chronicles', 'Select', 'Mosaic',
  'Flagship', 'Chrome', 'Origins', 'Noir', 'Illusions', 'Spectra', 'Absolute', 'Certified', 'Prestige', 'Status',
  'Threads', 'Zenith', 'Fleer', 'Skybox', 'Metal', 'Opulence', 'Elite', 'Recon', 'Playbook', 'Cosmic', 'Sapphire',
  'Finest', 'Heritage', 'Gallery', 'Paramount', 'Clearly Authentic', 'Black', 'One and One', 'Knights',
];

/** Insert / subset names that sit between the product line and the player. Not part of the set name. */
const INSERTS = [
  'Draft Class', 'Rated Rookie', 'Rising Stars', 'Young Kings', 'Countdown Complete', 'Instant Impact', 'Draft Picks',
  'Fast Break', 'Color Blast', 'Net Marvels', 'Sensational Signatures', 'Rookie Gear', 'Downtown', 'Kaboom',
  'Paragon', 'Astro', 'Dynagon', 'Essentials', 'Dominance', 'Emergent', 'Fireworks', 'Splash', 'Ignition', 'Marvels',
  'Legend', 'Legends', 'Legacy', 'Mojo', 'Hyper', 'Disco', 'Shimmer', 'Choice', 'Rookie Kings', 'Rookies', 'Rookie',
  'Stars', 'Insert', 'Base', 'Basketball', 'NBA', 'WNBA', 'NBL', 'Trading Card', 'Trading', 'Card', 'Cards', 'Lot',
  'Bundle', 'Pack', 'Box', 'Set', 'Silver', 'Gold', 'Autograph', 'Auto', 'Patch', 'Jersey', 'Rated', 'Holo',
  'Refractor', 'Sunday', 'Big Time', 'Brilliance', 'Spotlight', 'Trophy', 'Lasers', 'Courtside', 'Aficionado',
  'Future', 'Emerald', 'Vintage', 'Throwback', 'Insider', 'Select', 'Winner', 'Draft', 'Class',
];

/** Words after a player's name that describe the card, not the player. */
const PARALLEL_WORDS = new Set([
  'red', 'blue', 'green', 'gold', 'silver', 'purple', 'orange', 'pink', 'black', 'white', 'bronze', 'yellow',
  'teal', 'aqua', 'neon', 'camo', 'tie-dye', 'astro', 'disco', 'shimmer', 'refractor', 'xfractor', 'holo',
  'holofoil', 'foil', 'laser', 'lasers', 'wave', 'mojo', 'hyper', 'cracked', 'ice', 'deep', 'space', 'emergent',
  'prizm', 'scope', 'sparkle', 'velocity', 'fluorescent', 'ruby', 'sapphire', 'emerald', 'pulsar', 'checkerboard',
  'snakeskin', 'tiger', 'zebra', 'donut', 'circles', 'dragon', 'scale', 'fast', 'break', 'pandora', 'electric',
  'etch', 'sepia', 'rainbow', 'platinum', 'copper', 'carbon', 'fiber', 'tri-color', 'magenta', 'lime', 'ultra',
  'reactive', 'galactic', 'cosmic', 'planetary', 'genesis', 'nebula', 'stellar', 'flash', 'nova', 'chinese',
  'new', 'year', 'independence', 'day', 'press', 'proof', 'preview', 'concourse', 'premier', 'club', 'suite',
  'courtside', 'tmall', 'optic',
]);

/** Words that can't be the second word of a player's name (they describe the card). */
const SECOND_BLOCK = new Set([
  'rc', 'rookie', 'rated', 'parallel', 'refractor', 'prizm', 'holo', 'holofoil', 'foil', 'auto', 'autograph',
  'patch', 'jersey', 'psa', 'bgs', 'sgc', 'cgc', 'ssp', 'sp', 'rpa', 'insert', 'base', 'card', 'cards', 'lot',
  'bundle', 'of', 'the', 'and', 'with', 'from', 'graded', 'raw', 'legend', 'legends', 'basketball', 'trading', 'nba',
  'wnba', 'nbl', 'draft', 'class', 'laser', 'lasers', 'astro', 'disco', 'paragon',
]);

/** Words that can't start a player's name: card descriptions and team cities ("Golden State Warriors"). */
const FIRST_BLOCK = new Set([
  ...SECOND_BLOCK, 'countdown', 'complete', 'dominance', 'emergent', 'dynagon', 'essentials', 'mojo', 'hyper',
  'shimmer', 'wave', 'ice', 'cracked', 'deep', 'space', 'golden', 'new', 'los', 'san', 'la', 'ny', 'oklahoma',
  'portland', 'phoenix', 'dallas', 'houston', 'miami', 'boston', 'chicago', 'brooklyn', 'toronto', 'detroit',
  'indiana', 'atlanta', 'orlando', 'memphis', 'denver', 'utah', 'minnesota', 'sacramento', 'washington',
  'cleveland', 'milwaukee', 'charlotte', 'philadelphia', 'team', 'checklist', 'header', 'sticker',
]);

const SUFFIXES = new Set(['jr.', 'jr', 'sr.', 'sr', 'ii', 'iii', 'iv']);

/** Sports other than basketball: these pages are about basketball cards only. */
const OTHER_SPORT_RE = /\b(football|nfl|baseball|mlb|hockey|nhl|soccer|afl|rugby|wwe|wrestling|ufc|golf|f1|formula|cricket)\b/i;

function phraseList(list: string[]): string[][] {
  return [...list].sort((a, b) => b.split(' ').length - a.split(' ').length).map((p) => p.split(' '));
}
const BRAND_PHRASES = phraseList(BRANDS);
const LINE_PHRASES = phraseList(SET_LINES);
const INSERT_PHRASES = phraseList(INSERTS);

function lc(s: string): string {
  return s.toLowerCase();
}

function matchPhrase(tokens: string[], pos: number, phrases: string[][]): { text: string; len: number } | null {
  for (const phrase of phrases) {
    if (pos + phrase.length > tokens.length) continue;
    let ok = true;
    for (let i = 0; i < phrase.length; i++) {
      if (lc(tokens[pos + i]) !== lc(phrase[i])) { ok = false; break; }
    }
    if (ok) return { text: phrase.join(' '), len: phrase.length };
  }
  return null;
}

function cleanTitle(title: unknown): string {
  return String(title ?? '')
    .replace(/[™®©]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Capitalised word that could be part of a person's name ("Wembanyama", "O'Neal", "Şengün", "OG", "AJ"). */
function looksLikeNameToken(tok: string): boolean {
  if (/^[A-Z]{2,3}$/.test(tok)) return !SECOND_BLOCK.has(lc(tok));
  return /^\p{Lu}[\p{L}'’.\-]*\p{L}$/u.test(tok) && /\p{Ll}/u.test(tok);
}

type ParsedTitle = {
  year?: string;
  brand?: string;
  lines: string[];
  playerTokens: string[];
  /** tokens after the player's name */
  rest: string[];
};

/** Splits "2023-24 Panini Prizm Victor Wembanyama #136 Silver Prizm RC" into its parts. */
export function parseCardTitle(titleRaw: unknown): ParsedTitle {
  const tokens = cleanTitle(titleRaw).split(' ').filter(Boolean);
  const out: ParsedTitle = { lines: [], playerTokens: [], rest: [] };
  let pos = 0;
  const y = tokens[0] && YEAR_RE.exec(tokens[0]);
  if (y) { out.year = tokens[0]; pos = 1; }

  // Header: maker, product line(s) and insert names, in any order, until the player's name starts.
  for (;;) {
    const brand = matchPhrase(tokens, pos, BRAND_PHRASES);
    if (brand && !out.brand) { out.brand = brand.text; pos += brand.len; continue; }
    const line = matchPhrase(tokens, pos, LINE_PHRASES);
    if (line) {
      // A product line right after the player's own surname is not possible here (we're still in the header).
      out.lines.push(line.text);
      pos += line.len;
      continue;
    }
    const insert = matchPhrase(tokens, pos, INSERT_PHRASES);
    if (insert) { pos += insert.len; continue; }
    break;
  }

  // Player: up to two name words, plus a Jr./Sr./II suffix.
  const name: string[] = [];
  while (pos < tokens.length) {
    const tok = tokens[pos];
    if (/[#\d/]/.test(tok)) break;
    const lower = lc(tok);
    if (name.length >= 1 && SUFFIXES.has(lower)) { name.push(tok); pos++; break; }
    if (name.length >= 2) break;
    if ((name.length === 0 ? FIRST_BLOCK : SECOND_BLOCK).has(lower)) break;
    if (!looksLikeNameToken(tok)) break;
    name.push(tok);
    pos++;
  }
  out.playerTokens = name;
  out.rest = tokens.slice(pos);
  return out;
}

const PLACEHOLDER_NAME_RE = /^(unknown|n\/?a|none|null|various|trading card|card|player|tbc|tbd)$/i;

function normalizedForMatch(s: string): string {
  return slugify(s).replace(/-/g, ' ');
}

/** Display name for a card's player, or null when the listing doesn't name one we can trust. */
export function extractPlayerName(p: Pick<Product, 'title'> & { player?: unknown }): string | null {
  const title = cleanTitle(p.title);
  const field = typeof p.player === 'string' ? cleanTitle(p.player) : '';
  // The seller/AI-identified player field is used when the title actually carries that name.
  if (field && field.length >= 3 && field.length <= 40 && !/\d/.test(field) && !PLACEHOLDER_NAME_RE.test(field)) {
    const f = normalizedForMatch(field);
    if (f && ` ${normalizedForMatch(title)} `.includes(` ${f} `)) return field.replace(/[™®©]/g, '').trim();
  }
  const parsed = parseCardTitle(title);
  const core = parsed.playerTokens.filter((t) => !SUFFIXES.has(lc(t)));
  if (core.length !== 2) return null;
  if (core.some((t) => t.replace(/[^\p{L}]/gu, '').length < 2)) return null;
  const name = parsed.playerTokens.join(' ');
  if (PLACEHOLDER_NAME_RE.test(name)) return null;
  return name;
}

export function playerSlug(name: string): string {
  return slugify(name);
}

/** True when the listing is clearly another sport (these pages are basketball only). */
function isOtherSport(p: Partial<Product>): boolean {
  return [p.subCategory, p.category, (p as any).sport].some((v) => typeof v === 'string' && OTHER_SPORT_RE.test(v));
}

export type SetInfo = { slug: string; name: string };

/** The set a card belongs to ("2023-24 Panini Prizm Basketball"), or null when year or product line is unknown. */
export function extractSet(p: Pick<Product, 'title'> & { year?: unknown; brand?: unknown; manufacturer?: unknown; model?: unknown }): SetInfo | null {
  const parsed = parseCardTitle(p.title);
  let year = parsed.year;
  if (!year) {
    const n = Number(p.year);
    if (Number.isInteger(n) && n >= 1900 && n <= 2100) year = String(n);
  }
  if (!year) return null;
  const fieldBrand = [p.brand, p.manufacturer].find((v) => typeof v === 'string' && v.trim()) as string | undefined;
  let brand = parsed.brand;
  if (!brand && fieldBrand) {
    const m = matchPhrase(cleanTitle(fieldBrand).split(' '), 0, BRAND_PHRASES);
    brand = m?.text;
  }
  let lines = parsed.lines;
  if (!lines.length && typeof p.model === 'string' && p.model.trim()) {
    // Autofast stores the product line in `model` (sometimes with the maker in front).
    const tokens = cleanTitle(p.model).split(' ');
    const afterBrand = matchPhrase(tokens, 0, BRAND_PHRASES);
    const rest = afterBrand ? tokens.slice(afterBrand.len) : tokens;
    const known = matchPhrase(rest, 0, LINE_PHRASES);
    if (known && known.len === rest.length) lines = [known.text];
  }
  if (!lines.length && !(brand && SELF_SET_BRANDS.has(brand))) return null;
  // "Fleer" as maker and product line: don't say it twice.
  const parts = [year, brand, ...lines.filter((l) => !brand || lc(l) !== lc(brand))].filter(Boolean) as string[];
  const name = `${parts.join(' ')} Basketball`;
  const slug = slugify(name);
  if (!slug) return null;
  return { slug, name };
}

/** Rookie card: the title says RC or Rookie (Rated Rookie included). */
export function isRookieCard(title: unknown): boolean {
  return /\b(rc|rookie)\b/i.test(cleanTitle(title));
}

/** Short parallel / variant label from the title text after the player's name ("Red /275", "Green Laser"). */
export function parallelLabel(p: Pick<Product, 'title'> & { player?: unknown; parallel?: unknown }): string | null {
  const field = typeof p.parallel === 'string' ? cleanTitle(p.parallel) : '';
  if (field && field.length <= 40 && !/^(none|n\/?a|base|unknown)$/i.test(field)) return field;
  const parsed = parseCardTitle(p.title);
  if (!parsed.playerTokens.length) return null;
  const words: string[] = [];
  let numbering = '';
  for (const tok of parsed.rest) {
    const n = /^\/(\d{1,4})$/.exec(tok);
    if (n) { numbering = `/${n[1]}`; continue; }
    if (PARALLEL_WORDS.has(lc(tok)) && lc(tok) !== 'parallel') words.push(tok);
  }
  // A lone "Prizm" is the product line, not a variant.
  const filtered = words.length === 1 && lc(words[0]) === 'prizm' ? [] : words;
  const label = [...filtered, numbering].filter(Boolean).join(' ').trim();
  return label || null;
}

// ---------------------------------------------------------------------------
// Entity index
// ---------------------------------------------------------------------------

function pickDisplay(variants: Map<string, number>): string {
  let best = '';
  let bestN = -1;
  for (const [name, n] of variants) {
    // Prefer the most common spelling; on a tie, the one with accents.
    const accented = /[^\x00-\x7f]/.test(name);
    const bestAccented = /[^\x00-\x7f]/.test(best);
    if (n > bestN || (n === bestN && accented && !bestAccented)) { best = name; bestN = n; }
  }
  return best;
}

function secondsOf(v: any): number {
  if (!v) return 0;
  if (typeof v.seconds === 'number') return v.seconds;
  if (typeof v._seconds === 'number') return v._seconds;
  if (v instanceof Date) return Math.floor(v.getTime() / 1000);
  if (typeof v === 'string' || typeof v === 'number') { const t = new Date(v).getTime(); return Number.isFinite(t) ? Math.floor(t / 1000) : 0; }
  return 0;
}

/** A basketball card listing that can feed these pages (not Pokémon, coins, sneakers or other sports). */
export function isBasketballCard(p: Partial<Product>): boolean {
  if (!p?.id) return false;
  const row = toSearchLite(p.id, p as Record<string, any>);
  return !!row && row.kind === 'cards' && !isOtherSport(p);
}

/**
 * A listing that sold on Benched, as a sale record. Listings marked sold because an external
 * (Facebook) listing disappeared are not Benched sales and are left out.
 */
export function toCardSale(p: Product): CardSale | null {
  if (!p?.id || (p as any).status !== 'sold') return null;
  if ((p as any).externalUrl || (p as any).externalSource) return null;
  const price = Number(p.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const secs = secondsOf((p as any).soldAt) || secondsOf((p as any).updatedAt);
  if (!secs) return null;
  return { id: p.id, title: cleanTitle(p.title), price, soldAtMs: secs * 1000 };
}

type Bucket = { variants: Map<string, number>; live: Product[]; sold: CardSale[] };

export type EntityIndex = {
  players: Map<string, CardEntity>;
  sets: Map<string, CardEntity>;
};

function add(map: Map<string, Bucket>, slug: string, name: string, item: { live?: Product; sold?: CardSale }) {
  let b = map.get(slug);
  if (!b) { b = { variants: new Map(), live: [], sold: [] }; map.set(slug, b); }
  b.variants.set(name, (b.variants.get(name) || 0) + 1);
  if (item.live) b.live.push(item.live);
  if (item.sold) b.sold.push(item.sold);
}

/**
 * Groups live listings and Benched sales into player and set entities.
 * `soldProducts` are raw sold listings; they are filtered here.
 */
export function buildEntityIndex(liveProducts: Product[], soldProducts: Product[]): EntityIndex {
  const players = new Map<string, Bucket>();
  const sets = new Map<string, Bucket>();
  const seen = new Set<string>();

  const place = (p: Product, item: { live?: Product; sold?: CardSale }) => {
    const player = extractPlayerName(p as any);
    if (player) { const slug = playerSlug(player); if (slug) add(players, slug, player, item); }
    const set = extractSet(p as any);
    if (set) add(sets, set.slug, set.name, item);
  };

  for (const p of liveProducts) {
    if (!p?.id || seen.has(p.id)) continue;
    if ((p as any).status && (p as any).status !== 'available') continue;
    if (!isBasketballCard(p)) continue;
    seen.add(p.id);
    place(p, { live: p });
  }
  for (const p of soldProducts) {
    if (!p?.id || seen.has(p.id)) continue;
    if (!isBasketballCard(p)) continue;
    const sale = toCardSale(p);
    if (!sale) continue;
    seen.add(p.id);
    place(p, { sold: sale });
  }

  const finish = (map: Map<string, Bucket>, kind: EntityKind): Map<string, CardEntity> => {
    const out = new Map<string, CardEntity>();
    for (const [slug, b] of map) {
      out.set(slug, {
        kind, slug, name: pickDisplay(b.variants),
        live: [...b.live].sort((a, c) => secondsOf((c as any).createdAt) - secondsOf((a as any).createdAt)),
        sold: [...b.sold].sort((a, c) => c.soldAtMs - a.soldAtMs),
      });
    }
    return out;
  };
  return { players: finish(players, 'player'), sets: finish(sets, 'set') };
}

export function entityItemCount(e: Pick<CardEntity, 'live' | 'sold'>): number {
  return e.live.length + e.sold.length;
}

/** Indexable, linked and in the sitemap only with enough live + sold listings. */
export function entityQualifies(e: Pick<CardEntity, 'live' | 'sold'> | null | undefined, min = MIN_ENTITY_ITEMS): boolean {
  return !!e && entityItemCount(e) >= min;
}

/** Qualifying entities, most listings first, then by name. */
export function qualifyingEntities(map: Map<string, CardEntity>, min = MIN_ENTITY_ITEMS): CardEntity[] {
  return [...map.values()]
    .filter((e) => entityQualifies(e, min))
    .sort((a, b) => entityItemCount(b) - entityItemCount(a) || b.live.length - a.live.length || a.name.localeCompare(b.name));
}

/** Newest listing or sale date across entities (undefined when none has a date). */
export function entityLastModified(entities: Pick<CardEntity, 'live' | 'sold'>[]): Date | undefined {
  let best = 0;
  for (const e of entities) {
    for (const p of e.live) {
      const secs = Math.max(secondsOf((p as any).updatedAt), secondsOf((p as any).createdAt));
      if (secs * 1000 > best) best = secs * 1000;
    }
    for (const s of e.sold) if (s.soldAtMs > best) best = s.soldAtMs;
  }
  return best > 0 ? new Date(best) : undefined;
}

export function entityPath(kind: EntityKind, slug: string): string {
  return `/${kind === 'player' ? 'players' : 'sets'}/${slug}`;
}

// ---------------------------------------------------------------------------
// Numbers and copy
// ---------------------------------------------------------------------------

export type PriceStats = { count: number; min: number; max: number; median: number };

export function priceStats(prices: number[]): PriceStats | null {
  const xs = prices.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  const median = xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  return { count: xs.length, min: xs[0], max: xs[xs.length - 1], median };
}

export function formatAud(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return `$${Number.isInteger(rounded) ? rounded : rounded.toFixed(2)}`;
}

function countWord(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listWithCounts(items: [string, number][], max: number): string {
  return items.slice(0, max).map(([n, c]) => `${n} (${c})`).join(', ');
}

function tally(values: (string | null | undefined)[]): [string, number][] {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Perth' });
}

export type EntitySummary = {
  liveStats: PriceStats | null;
  soldStats: PriceStats | null;
  lastSoldMs: number | null;
  rookieCount: number;
  parallels: [string, number][];
  /** For a player page: the sets they appear in. For a set page: the players. */
  related: [string, number][];
};

export function summarizeEntity(e: CardEntity): EntitySummary {
  const parallels = tally(e.live.map((p) => parallelLabel(p as any)));
  const relatedNames = e.kind === 'player'
    ? tally(e.live.map((p) => extractSet(p as any)?.name))
    : tally(e.live.map((p) => extractPlayerName(p as any)));
  return {
    liveStats: priceStats(e.live.map((p) => Number(p.price))),
    soldStats: priceStats(e.sold.map((s) => s.price)),
    lastSoldMs: e.sold.length ? Math.max(...e.sold.map((s) => s.soldAtMs)) : null,
    rookieCount: e.live.filter((p) => isRookieCard(p.title)).length,
    parallels,
    related: relatedNames,
  };
}

/** Short factual paragraphs generated from the data only. */
function rookieSentence(rookies: number, live: number): string {
  if (rookies === 1) return live === 1 ? 'It is listed as a rookie card (RC).' : '1 is listed as a rookie card (RC).';
  return rookies === live ? `All ${rookies} are listed as rookie cards (RC).` : `${rookies} are listed as rookie cards (RC).`;
}

export function entityWriteup(e: CardEntity, s: EntitySummary): string[] {
  const out: string[] = [];
  const subject = e.kind === 'player' ? `${e.name} cards` : `cards from the ${e.name} set`;
  if (s.liveStats) {
    const st = s.liveStats;
    out.push(
      `Benched has ${countWord(st.count, 'live listing')} of ${subject}, ${st.max > st.min ? `priced from ${formatAud(st.min)} to ${formatAud(st.max)} AUD` : `priced at ${formatAud(st.min)} AUD`}` +
      `${st.count > 1 ? ` (median ${formatAud(st.median)})` : ''}.` +
      `${s.rookieCount ? ` ${rookieSentence(s.rookieCount, st.count)}` : ''}`,
    );
  } else {
    out.push(`There are no live listings of ${subject} on Benched right now.`);
  }
  if (s.related.length) {
    out.push(e.kind === 'player'
      ? `The live listings come from ${countWord(s.related.length, 'set')}: ${listWithCounts(s.related, 5)}.`
      : `Players with live cards in this set on Benched: ${listWithCounts(s.related, 6)}.`);
  }
  if (s.parallels.length) {
    out.push(`Parallels and variants named in the listing titles: ${listWithCounts(s.parallels, 5)}.`);
  }
  if (s.soldStats && s.lastSoldMs) {
    const st = s.soldStats;
    out.push(
      `${countWord(st.count, 'card')} of this kind ${st.count === 1 ? 'has' : 'have'} sold on Benched, ` +
      `${st.count > 1 ? `from ${formatAud(st.min)} to ${formatAud(st.max)} AUD (median ${formatAud(st.median)}), ` : `for ${formatAud(st.min)} AUD, `}` +
      `most recently on ${formatDate(s.lastSoldMs)}.`,
    );
  } else {
    out.push('No sales of these cards have been recorded on Benched yet.');
  }
  return out;
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 0) || cut.length).replace(/[,;:.\s]+$/, '')}…`;
}

export function entityTitle(e: Pick<CardEntity, 'name'>): string {
  return `${e.name} Cards for Sale in Australia`;
}

/** Meta description built from the numbers on the page (under 160 characters). */
export function entityDescription(e: CardEntity, s: EntitySummary): string {
  const what = `${e.name} cards`;
  const parts: string[] = [];
  if (s.liveStats) {
    const st = s.liveStats;
    parts.push(`Buy ${what} in Australia on Benched: ${countWord(st.count, 'live listing')} from ${formatAud(st.min)}${st.max > st.min ? ` to ${formatAud(st.max)}` : ''} AUD.`);
  } else {
    parts.push(`${what[0].toUpperCase()}${what.slice(1)} in Australia on Benched.`);
  }
  if (s.soldStats) parts.push(`See ${countWord(s.soldStats.count, 'recent Benched sale')}.`);
  parts.push('Pay by PayID or cash.');
  return clip(parts.join(' '), 158);
}
