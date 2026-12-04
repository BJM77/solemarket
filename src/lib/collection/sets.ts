/**
 * Set tracker (on top of My Collection): a signed-in customer tracks a card set, e.g.
 * "2023-24 Panini Prizm", and sees which cards they own, which are missing, and which
 * missing cards are for sale on Benched right now.
 *
 * Stored at users/{uid}/tracked_sets/{setId} (owner-only; written by server actions).
 * Pure helpers only (no Firebase), so they can be unit tested and shared by client and server.
 *
 * Where a checklist comes from (all free and legal):
 * - 'community': cards seen on Benched listings (live and sold) and in your own collection for
 *   this set. Always shown as PARTIAL: it only knows cards someone has listed or scanned.
 * - 'import': a checklist the customer pasted (CSV or one card per line).
 * - 'ai': a Gemini draft the customer checked and saved. Shown as unverified.
 * - 'pokemontcg': the official card list from the free Pokémon TCG API (pokemontcg.io).
 */

export const SET_CATEGORIES = ['basketball', 'pokemon', 'other'] as const;
export type SetCategory = (typeof SET_CATEGORIES)[number];
export const CHECKLIST_SOURCES = ['community', 'import', 'ai', 'pokemontcg'] as const;
export type ChecklistSource = (typeof CHECKLIST_SOURCES)[number];

export const MAX_TRACKED_SETS = 50;
export const MAX_CHECKLIST = 1500;

export interface ChecklistEntry {
  /** Card number as printed (e.g. "136", "RC-12", "TG01"). */
  number: string;
  name: string;
  /** Team, rarity or a short note. */
  note?: string;
  rookie?: boolean;
}

export interface TrackedSetInput {
  /** Year or season label, e.g. "2023-24" or "2021". Optional for Pokémon. */
  year: string;
  /** Product name, e.g. "Panini Prizm" or "Evolving Skies". */
  setName: string;
  category: SetCategory;
}

export interface TrackedSet extends TrackedSetInput {
  id: string;
  ownerId: string;
  checklist: ChecklistEntry[];
  /** Where the stored checklist came from ('community' when nothing is stored). */
  checklistSource: ChecklistSource;
  /** True only for an official list (pokemontcg) or one the customer confirmed is the full set. */
  checklistComplete: boolean;
  pokemonSetId?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Something that may belong to a set: a collection card or a Benched listing. */
export interface SetCandidate {
  title?: string;
  /** Explicit set / product field (collection `set`, listing `model`). */
  setField?: string;
  brand?: string;
  extra?: string;
  year?: number | string | null;
  cardNumber?: string;
  player?: string;
}

export interface ListingLite {
  id: string;
  title: string;
  url: string;
  price: number;
  status: 'available' | 'sold';
  model?: string;
  brand?: string;
  manufacturer?: string;
  subCategory?: string;
  year?: number | null;
  cardNumber?: string;
  player?: string;
  imageUrl?: string;
}

export interface OwnedLite {
  id: string;
  title: string;
  set: string;
  brand: string;
  year: number | null;
  cardNumber: string;
  player: string;
  parallel: string;
  status: 'owned' | 'for-sale' | 'sold';
  frontImageUrl: string;
  subCategory?: string;
}

export interface ChecklistRow extends ChecklistEntry {
  key: string;
  owned: { id: string; title: string; parallel: string; frontImageUrl: string }[];
  forSale: { id: string; title: string; url: string; price: number; imageUrl?: string }[];
  /** Only seen on Benched/your collection, not on the stored checklist. */
  community: boolean;
  /** Fallback search on Benched for this card. */
  searchUrl: string;
}

export interface SetProgress {
  owned: number;
  total: number;
  missing: number;
  forSaleMissing: number;
  pct: number;
  partial: boolean;
  /** Owned cards that matched the set but have no card number (can't be ticked off). */
  unnumbered: number;
}

const clean = (v: unknown, max = 120) => (v == null ? '' : String(v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max));

export function normaliseText(s: unknown): string {
  return String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
}

const SEASON_RE = /\b((?:19|20)\d{2})\s*[-/–]\s*(\d{2}|(?:19|20)\d{2})\b/;

/** "2023-24" -> {start:2023,end:2024}; "2021" -> {start:2021,end:null}; "" -> null. */
export function parseYearLabel(label: unknown): { start: number; end: number | null } | null {
  const s = String(label ?? '').trim();
  const m = s.match(SEASON_RE);
  if (m) {
    const start = Number(m[1]);
    const endRaw = m[2].length === 2 ? Number(String(start).slice(0, 2) + m[2]) : Number(m[2]);
    return { start, end: endRaw === start + 1 ? endRaw : null };
  }
  const y = s.match(/\b((?:19|20)\d{2})\b/);
  return y ? { start: Number(y[1]), end: null } : null;
}

/** Tidy a year label: "2023/24" -> "2023-24", "2023-2024" -> "2023-24". */
export function formatYearLabel(label: unknown): string {
  const p = parseYearLabel(label);
  if (!p) return '';
  return p.end ? `${p.start}-${String(p.end).slice(2)}` : String(p.start);
}

/** Words that carry no set identity. */
const GENERIC = new Set([
  'the', 'and', 'of', 'set', 'series', 'base', 'card', 'cards', 'trading', 'tcg', 'basketball', 'nba', 'pokemon', 'english',
  'hobby', 'retail', 'box', 'edition', 'collection', 'checklist', 'sports', 'sport', 'game',
]);

/** Product lines that turn a set into a different set ("Prizm" vs "Prizm Draft Picks"). */
const PRODUCT_LINES = new Set([
  'draft', 'picks', 'chrome', 'optic', 'mosaic', 'select', 'hoops', 'donruss', 'prizm', 'monopoly', 'flawless', 'obsidian',
  'contenders', 'revolution', 'origins', 'noir', 'spectra', 'immaculate', 'national', 'treasures', 'crown', 'royale',
  'absolute', 'certified', 'chronicles', 'phoenix', 'recon', 'illusions', 'instant', 'finest', 'bowman', 'fleer', 'skybox',
  'stadium', 'club', 'heritage', 'court', 'kings', 'impeccable', 'luminance', 'one', 'eminence', 'clearly', 'dominion',
  'elite', 'threads', 'playbook', 'encased', 'photogenic', 'cosmic', 'sapphire', 'xr', 'mvp', 'spx', 'exquisite',
]);

/** Card makers: optional when matching (many records only say "Prizm"). */
const MAKERS = new Set(['panini', 'topps', 'upper', 'deck', 'leaf', 'futera']);

/** Identity words of a set name ("Panini Prizm Basketball" -> ["panini","prizm"]). */
export function setTokens(setName: unknown): string[] {
  return [...new Set(normaliseText(setName).split(' ').filter((t) => t && !GENERIC.has(t) && !/^\d{4}(-\d{2})?$/.test(t)))];
}

function yearMatches(set: Pick<TrackedSetInput, 'year'>, c: SetCandidate): boolean {
  const want = parseYearLabel(set.year);
  if (!want) return true; // no year on the set (e.g. a Pokémon expansion): match on name only
  const text = `${c.title ?? ''} ${c.setField ?? ''}`;
  const season = text.match(SEASON_RE);
  if (season) return Number(season[1]) === want.start;
  const y = Number(c.year);
  if (!Number.isFinite(y) || y < 1900) {
    const inText = parseYearLabel(text);
    return inText ? inText.start === want.start || (!!want.end && inText.start === want.end) : false;
  }
  return y === want.start || (!!want.end && y === want.end);
}

/** Does a collection card or listing belong to this set? */
export function candidateMatchesSet(set: TrackedSetInput, c: SetCandidate): boolean {
  const tokens = setTokens(set.setName);
  if (!tokens.length) return false;
  const required = tokens.filter((t) => !MAKERS.has(t));
  const hay = new Set(normaliseText([c.title, c.setField, c.brand, c.extra].filter(Boolean).join(' ')).split(' '));
  if (!(required.length ? required : tokens).every((t) => hay.has(t))) return false;
  // A different product line in the explicit set field ("Prizm Draft Picks" when tracking "Prizm") is a different set.
  if (c.setField) {
    const want = new Set(tokens);
    const extraLines = setTokens(c.setField).filter((t) => !want.has(t) && PRODUCT_LINES.has(t));
    if (extraLines.length) return false;
  }
  return yearMatches(set, c);
}

/** "#001" -> "1", "25/102" -> "25", "RC-12" -> "rc-12", "TG01" -> "tg01". */
export function cardNumberKey(raw: unknown): string {
  let s = String(raw ?? '').trim().toLowerCase().replace(/^(no\.?|#)\s*/, '').replace(/^#/, '');
  s = s.split('/')[0].trim().replace(/\s+/g, '');
  if (/^\d+$/.test(s)) s = String(Number(s));
  return s.slice(0, 20);
}

/** Card number from a listing title ("... #136 ..." or "... 25/102 ..."). */
export function numberFromTitle(title: unknown): string {
  const t = String(title ?? '');
  const hash = t.match(/#\s*([A-Za-z]{0,4}-?\d{1,4}[A-Za-z]?)\b/);
  if (hash) return hash[1];
  const slash = t.match(/\b(\d{1,3})\s*\/\s*\d{2,3}\b/);
  return slash ? slash[1] : '';
}

function numberCollator(a: string, b: string): number {
  const na = Number(a), nb = Number(b);
  const an = Number.isFinite(na), bn = Number.isFinite(nb);
  if (an && bn) return na - nb;
  if (an) return -1;
  if (bn) return 1;
  return a.localeCompare(b, 'en', { numeric: true });
}

/**
 * Parse a pasted checklist. Accepts one card per line in common shapes:
 *   "1 LeBron James", "#1 LeBron James - Lakers", "001, LeBron James, Lakers, RC",
 *   "1\tLeBron James\tLakers", or a CSV with a header row (number,name,team).
 * Lines without a card number are skipped (reported back as `skipped`).
 */
export function parseChecklistText(text: string, max = MAX_CHECKLIST): { entries: ChecklistEntry[]; skipped: number; duplicates: number } {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out: ChecklistEntry[] = [];
  const seen = new Set<string>();
  let skipped = 0, duplicates = 0;
  lines.forEach((line, idx) => {
    if (idx === 0 && /^(card\s*)?(#|no\.?|num(ber)?)\s*[,\t;]/i.test(line)) return; // header row
    let number = '', rest = '';
    const delim = line.includes('\t') ? '\t' : (/^[#\w-]+\s*[,;]/.test(line) ? (line.includes(';') && !line.includes(',') ? ';' : ',') : null);
    if (delim) {
      const parts = line.split(delim).map((p) => p.trim().replace(/^"|"$/g, ''));
      number = parts[0];
      rest = parts.slice(1).filter(Boolean).join(' - ');
    } else {
      const m = line.match(/^#?\s*([A-Za-z]{0,5}-?\d{1,4}[A-Za-z]?)\b[\s.:)\-–]*(.*)$/);
      if (m) { number = m[1]; rest = m[2]; }
    }
    number = clean(number.replace(/^#/, ''), 20);
    if (!number || !/\d/.test(number)) { skipped++; return; }
    const rookie = /\b(rc|rookie)\b/i.test(rest);
    const segs = rest.replace(/\b(rc|rookie card|rookie)\b/gi, ' ').split(/\s+[-–|]\s+|\s*,\s*/).map((s) => clean(s, 80)).filter(Boolean);
    const name = segs[0] || '';
    const note = segs.slice(1).join(', ').slice(0, 80);
    const key = cardNumberKey(number);
    if (!key) { skipped++; return; }
    if (seen.has(key)) { duplicates++; return; }
    if (out.length >= max) { skipped++; return; }
    seen.add(key);
    const entry: ChecklistEntry = { number, name: name || `Card ${number}` };
    if (note) entry.note = note;
    if (rookie) entry.rookie = true;
    out.push(entry);
  });
  out.sort((a, b) => numberCollator(cardNumberKey(a.number), cardNumberKey(b.number)));
  return { entries: out, skipped, duplicates };
}

/** Checklist entries back to editable text (one per line). */
export function checklistToText(entries: ChecklistEntry[]): string {
  return entries.map((e) => [e.number, e.name, e.note || '', e.rookie ? 'RC' : ''].filter(Boolean).join(' - ').replace(/^([^ ]+) - /, '$1 ')).join('\n');
}

export function sanitizeEntries(raw: unknown, max = MAX_CHECKLIST): ChecklistEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ChecklistEntry[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const number = clean((r as any)?.number, 20).replace(/^#/, '');
    const key = cardNumberKey(number);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const e: ChecklistEntry = { number, name: clean((r as any)?.name, 80) || `Card ${number}` };
    const note = clean((r as any)?.note, 80);
    if (note) e.note = note;
    if ((r as any)?.rookie === true) e.rookie = true;
    out.push(e);
    if (out.length >= max) break;
  }
  return out;
}

export function sanitizeSetInput(input: Record<string, unknown>): TrackedSetInput {
  const category = (SET_CATEGORIES as readonly string[]).includes(String(input.category)) ? (input.category as SetCategory) : 'basketball';
  const year = formatYearLabel(input.year);
  const setName = clean(input.setName, 80);
  return { year, setName, category };
}

/** Problems with a set before it can be tracked, or null. */
export function validateSetInput(s: TrackedSetInput): string | null {
  if (!s.setName || !setTokens(s.setName).length) return 'Enter the set name, e.g. "Panini Prizm".';
  if (s.category !== 'pokemon' && !s.year) return 'Enter the year or season, e.g. "2023-24".';
  return null;
}

/** Stable id so the same set can't be tracked twice ("2023-24-panini-prizm"). */
export function trackedSetKey(s: TrackedSetInput): string {
  const base = `${s.year} ${normaliseText(s.setName)}`.trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (base || 'set').slice(0, 80);
}

export function setDisplayName(s: Pick<TrackedSetInput, 'year' | 'setName' | 'category'>): string {
  const sport = s.category === 'basketball' && !/basketball/i.test(s.setName) ? ' Basketball' : '';
  return `${s.year ? `${s.year} ` : ''}${s.setName}${sport}`.trim();
}

export function browseSearchUrl(set: TrackedSetInput, entry: Pick<ChecklistEntry, 'number' | 'name'>): string {
  const name = /^Card /.test(entry.name) ? '' : entry.name;
  const q = [set.year, set.setName, name, `#${entry.number}`].filter(Boolean).join(' ');
  return `/browse?q=${encodeURIComponent(q)}`;
}

function listingCandidate(l: ListingLite): SetCandidate {
  return { title: l.title, setField: l.model, brand: [l.brand, l.manufacturer].filter(Boolean).join(' '), extra: l.subCategory, year: l.year, cardNumber: l.cardNumber, player: l.player };
}
function ownedCandidate(o: OwnedLite): SetCandidate {
  return { title: o.title, setField: o.set, brand: o.brand, extra: o.subCategory, year: o.year, cardNumber: o.cardNumber, player: o.player };
}

const listingNumber = (l: ListingLite) => cardNumberKey(l.cardNumber || numberFromTitle(l.title));

/** Short card name from a listing when it has no player field. */
function nameFromListing(set: TrackedSetInput, l: ListingLite): string {
  if (l.player) return clean(l.player, 80);
  const drop = new Set([...setTokens(set.setName), ...GENERIC, 'rc', 'rookie', 'psa', 'bgs', 'cgc', 'sgc', 'raw']);
  const words = String(l.title || '').replace(SEASON_RE, ' ').replace(/#\s*\S+/g, ' ').split(/\s+/)
    .filter((w) => w && !drop.has(normaliseText(w)) && !/^\d/.test(w));
  return clean(words.slice(0, 3).join(' '), 80);
}

/**
 * The checklist grid for one set: stored entries, plus (unless the stored list is complete)
 * cards seen on Benched listings and in the owner's collection. Each row says whether the
 * owner has it and which live Benched listings match.
 */
export function buildSetRows(set: TrackedSet, owned: OwnedLite[], listings: ListingLite[]): { rows: ChecklistRow[]; progress: SetProgress; communityAdded: number } {
  const rows = new Map<string, ChecklistRow>();
  const mk = (e: ChecklistEntry, community: boolean): ChecklistRow => ({
    ...e, key: cardNumberKey(e.number), owned: [], forSale: [], community, searchUrl: browseSearchUrl(set, e),
  });
  for (const e of set.checklist) {
    const key = cardNumberKey(e.number);
    if (key && !rows.has(key)) rows.set(key, mk(e, false));
  }
  const allowExtra = !set.checklistComplete;
  let communityAdded = 0, unnumbered = 0;

  const mine = owned.filter((o) => o.status !== 'sold' && candidateMatchesSet(set, ownedCandidate(o)));
  for (const o of mine) {
    const key = cardNumberKey(o.cardNumber);
    if (!key) { unnumbered++; continue; }
    let row = rows.get(key);
    if (!row && allowExtra) { row = mk({ number: o.cardNumber.replace(/^#/, ''), name: o.player || o.title }, true); rows.set(key, row); communityAdded++; }
    row?.owned.push({ id: o.id, title: o.title, parallel: o.parallel, frontImageUrl: o.frontImageUrl });
  }

  for (const l of listings) {
    if (!candidateMatchesSet(set, listingCandidate(l))) continue;
    const key = listingNumber(l);
    if (!key) continue;
    let row = rows.get(key);
    if (!row && allowExtra) { row = mk({ number: l.cardNumber?.replace(/^#/, '') || numberFromTitle(l.title), name: nameFromListing(set, l) || 'Unknown' }, true); rows.set(key, row); communityAdded++; }
    if (row && l.status === 'available' && row.forSale.length < 5) {
      row.forSale.push({ id: l.id, title: l.title, url: l.url, price: l.price, imageUrl: l.imageUrl });
    }
  }

  const list = [...rows.values()].sort((a, b) => numberCollator(a.key, b.key));
  for (const r of list) r.forSale.sort((a, b) => a.price - b.price);
  const ownedCount = list.filter((r) => r.owned.length).length;
  const total = list.length;
  const missingRows = list.filter((r) => !r.owned.length);
  return {
    rows: list,
    communityAdded,
    progress: {
      owned: ownedCount,
      total,
      missing: missingRows.length,
      forSaleMissing: missingRows.filter((r) => r.forSale.length).length,
      pct: total ? Math.round((ownedCount / total) * 100) : 0,
      partial: !set.checklistComplete,
      unnumbered,
    },
  };
}

/** "You own 42/300 of 2023-24 Panini Prizm Basketball" (with "cards seen so far" when partial). */
export function progressSentence(set: Pick<TrackedSetInput, 'year' | 'setName' | 'category'>, p: SetProgress): string {
  const base = `You own ${p.owned}/${p.total} of ${setDisplayName(set)}`;
  return p.partial ? `${base} (cards known so far)` : base;
}

export function checklistSourceLabel(source: ChecklistSource, complete: boolean): string {
  switch (source) {
    case 'pokemontcg': return 'Official card list from the Pokémon TCG API';
    case 'ai': return complete ? 'AI draft you checked and marked complete' : 'AI draft you saved (not verified)';
    case 'import': return complete ? 'Checklist you imported (marked complete)' : 'Checklist you imported';
    default: return 'Community checklist: only cards seen on Benched and in your collection';
  }
}

/** Groups in the owner's collection that look like sets worth tracking (2+ cards, not yet tracked). */
export function suggestSets(owned: OwnedLite[], tracked: Pick<TrackedSetInput, 'year' | 'setName'>[], max = 6): { year: string; setName: string; category: SetCategory; count: number }[] {
  const trackedKeys = new Set(tracked.map((t) => trackedSetKey({ ...t, category: 'basketball' })));
  const groups = new Map<string, { year: string; setName: string; category: SetCategory; count: number }>();
  for (const o of owned) {
    if (o.status === 'sold' || !o.set || !setTokens(o.set).length) continue;
    const isPokemon = /pok[eé]mon/i.test(`${o.subCategory ?? ''} ${o.title}`);
    const fromText = o.set.match(SEASON_RE) ? formatYearLabel(o.set) : formatYearLabel(o.title.match(SEASON_RE)?.[0] || '');
    const year = fromText || (o.year ? String(o.year) : '');
    if (!year && !isPokemon) continue;
    const setName = clean(o.set.replace(SEASON_RE, '').replace(/\b(19|20)\d{2}\b/, ''), 80);
    const brand = o.brand && !normaliseText(setName).includes(normaliseText(o.brand)) && !isPokemon ? `${o.brand} ` : '';
    const name = `${brand}${setName}`.trim();
    const key = trackedSetKey({ year: isPokemon ? '' : year, setName: name, category: 'basketball' });
    if (trackedKeys.has(key)) continue;
    const g = groups.get(key) || { year: isPokemon ? '' : year, setName: name, category: (isPokemon ? 'pokemon' : 'basketball') as SetCategory, count: 0 };
    g.count++;
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.count >= 2).sort((a, b) => b.count - a.count).slice(0, max);
}

/** pokemontcg.io set list -> a short picker list (newest first). */
export interface PokemonSetLite { id: string; name: string; series: string; printedTotal: number; total: number; releaseDate: string }
export function filterPokemonSets(sets: PokemonSetLite[], q: string, max = 12): PokemonSetLite[] {
  const tokens = normaliseText(q).split(' ').filter(Boolean);
  if (!tokens.length) return [];
  return sets
    .filter((s) => { const hay = normaliseText(`${s.name} ${s.series} ${s.id}`); return tokens.every((t) => hay.includes(t)); })
    .sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)))
    .slice(0, max);
}

/** pokemontcg.io cards -> checklist entries. */
export function pokemonCardsToEntries(cards: { number?: string; name?: string; rarity?: string }[]): ChecklistEntry[] {
  const entries = sanitizeEntries(cards.map((c) => ({ number: c.number, name: c.name, note: c.rarity })));
  return entries.sort((a, b) => numberCollator(cardNumberKey(a.number), cardNumberKey(b.number)));
}

export function friendlySetError(e: unknown): string {
  const msg = String((e as any)?.message || e || '');
  if (/permission|PERMISSION_DENIED|insufficient/i.test(msg)) return 'The set tracker is not switched on for this site yet. Try again later.';
  if (/Unauthorized|Authentication required/i.test(msg)) return 'Please sign in again to see your sets.';
  return msg || 'Something went wrong. Please try again.';
}
