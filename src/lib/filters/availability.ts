/**
 * Pure helpers that decide which shopper filter options have at least one
 * live listing. Shared by the server cache, unit tests and the filter UI.
 *
 * Matching follows the same rules the browse grid uses when a chip or panel
 * option is clicked, so a shown option always returns results and a hidden
 * option would not have. Sold listings and drafts never count.
 */
import { isCoinListing } from '@/lib/coin-listings';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { aliasesForTeamFilter, TEAM_FILTERS } from '@/lib/filters/team-aliases';
import {
  BASKETBALL_LEAGUES,
  CARD_GRADES,
  CARD_MANUFACTURERS,
  CARD_SUB_CATEGORIES,
  DEAL_TIERS,
  DEFAULT_FILTER_CATEGORIES,
  DEFAULT_SIZES,
  DEFAULT_SNEAKER_CONDITIONS,
  GRADING_COMPANIES,
  POPULAR_PLAYERS,
  POPULAR_SNEAKER_MODELS,
  QUICK_PRICES,
  SNEAKER_BRANDS,
  SIZE_GENDERS,
} from '@/lib/filters/options';
import { facetCategory, normalizeSize, numericPrice } from '@/lib/filters/params';
import { isStorefrontSearchable } from '@/lib/search/inline';
import { normalizeCategory } from '@/lib/constants/marketplace';
import { deriveExtraOptions, mergeOptions } from '@/lib/filters/derived-options';

export type FilterStorefront = 'basketball' | 'coins' | 'pokemon';

export interface FilterContext {
  storefront: FilterStorefront;
  category?: string | null;
}

export interface FilterSourceRow {
  category?: string;
  subCategory?: string;
  brand?: string;
  model?: string;
  size?: string;
  year?: number;
  manufacturer?: string;
  gradingCompany?: string;
  grade?: string;
  player?: string;
  condition?: string;
  multiCardTier?: string;
  price: number;
  title: string;
  /** Lowercased searchable text: title, fields, keywords and description. */
  hay: string;
  storefront: FilterStorefront;
}

export interface FilterAvailability {
  brands: string[];
  sizes: string[];
  conditions: string[];
  categories: string[];
  subCategories: string[];
  manufacturers: string[];
  models: string[];
  gradingCompanies: string[];
  grades: string[];
  leagues: string[];
  teams: string[];
  players: string[];
  dealTiers: string[];
  priceChips: string[];
  sizeGenders: string[];
  /**
   * Options built from live listings that are not in the curated lists
   * (tidy labels, A-Z). Their keys are also in the matching list above.
   * Optional so older cached payloads still work.
   */
  extras?: FilterExtras;
}

export interface FilterExtras {
  brands: string[];
  models: string[];
  sizes: string[];
  subCategories: string[];
  manufacturers: string[];
  gradingCompanies: string[];
  players: string[];
}

/** Most extra options added per section, so a big catalogue can't flood a dropdown. */
export const EXTRA_OPTION_LIMITS: Record<keyof FilterExtras, number> = {
  brands: 30,
  models: 20,
  sizes: 20,
  subCategories: 15,
  manufacturers: 20,
  gradingCompanies: 10,
  players: 30,
};

export function normalizeKey(value: string | number | undefined | null): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word or phrase match, case-insensitive. */
export function textHas(hay: string, needle: string): boolean {
  const n = needle.trim().toLowerCase();
  if (!n || !hay) return false;
  if (/\s/.test(n)) return hay.includes(n);
  return new RegExp(`(?:^|[^a-z0-9])${escapeRe(n)}(?:$|[^a-z0-9])`).test(hay);
}

function eq(a?: string, b?: string): boolean {
  return !!a && !!b && normalizeKey(a) === normalizeKey(b);
}

function field(v: unknown): string | undefined {
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return undefined;
}

function toEpochSeconds(raw: unknown): number {
  if (!raw) return 0;
  const v = raw as { seconds?: number; _seconds?: number; toDate?: () => Date; value?: unknown };
  if (typeof v.seconds === 'number') return v.seconds;
  if (typeof v._seconds === 'number') return v._seconds;
  if (typeof v.toDate === 'function') return Math.floor(v.toDate().getTime() / 1000);
  if (raw instanceof Date) return Math.floor(raw.getTime() / 1000);
  if (typeof raw === 'string' || typeof raw === 'number') {
    const t = new Date(raw).getTime();
    return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
  }
  if (typeof v.value === 'string' || typeof v.value === 'number') return toEpochSeconds(v.value);
  return 0;
}

export function classifyStorefront(d: Record<string, unknown>): FilterStorefront {
  if (isCoinListing(d as any)) return 'coins';
  if (isPokemonListing(d as any)) return 'pokemon';
  return 'basketball';
}

/** Live, public, not-a-draft, not-sold listings that shoppers can actually open. */
export function isLiveFilterListing(d: Record<string, any> | null | undefined, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!isStorefrontSearchable(d) || !d) return false;
  if (String(d.status || '') !== 'available') return false;
  const rel = toEpochSeconds(d.publicReleaseAt);
  if (rel > 0 && rel > nowSec) return false;
  return true;
}

function keywordsOf(d: Record<string, any>): string {
  if (Array.isArray(d.keywords)) return d.keywords.map(String).join(' ');
  return typeof d.keywords === 'string' ? d.keywords : '';
}

export function toFilterSourceRow(d: Record<string, any> | null | undefined, nowSec?: number): FilterSourceRow | null {
  if (!isLiveFilterListing(d, nowSec) || !d) return null;
  const title = String(d.title).trim();
  const parts = [
    title,
    d.brand, d.model, d.subCategory, d.manufacturer, d.player,
    d.gradingCompany, d.grade, d.cardNumber, d.condition, d.size, d.year,
    keywordsOf(d),
    d.description,
  ].filter((v) => v != null && v !== '').map(String);
  return {
    category: field(d.category),
    subCategory: field(d.subCategory),
    brand: field(d.brand),
    model: field(d.model),
    size: d.size != null && d.size !== '' ? normalizeSize(d.size) : undefined,
    year: Number.isFinite(Number(d.year)) && Number(d.year) > 1800 ? Number(d.year) : undefined,
    manufacturer: field(d.manufacturer),
    gradingCompany: field(d.gradingCompany),
    grade: field(d.grade),
    player: field(d.player),
    condition: field(d.condition),
    multiCardTier: field(d.multiCardTier)?.toLowerCase(),
    price: numericPrice(d),
    title,
    hay: parts.join(' ').toLowerCase(),
    storefront: classifyStorefront(d),
  };
}

export function rowsForContext(rows: FilterSourceRow[], ctx: FilterContext): FilterSourceRow[] {
  return rows.filter((row) => {
    if (row.storefront !== ctx.storefront) return false;
    const category = ctx.category;
    if (!category) return true;
    const want = facetCategory(category);
    if (want === 'sneakers') return facetCategory(row.category) === 'sneakers';
    if (want === 'cards') return facetCategory(row.category) === 'cards';
    if (want === 'coins') return facetCategory(row.category) === 'coins';
    const a = normalizeCategory(row.category);
    const b = normalizeCategory(category);
    return a === b || normalizeKey(row.category) === normalizeKey(category);
  });
}

/**
 * Quick-chip / advanced-panel brand options set both `brand` and `subCategory`
 * to the same label, and the grid then matches brand OR sub-category OR
 * keywords / title (so "Yeezy" still hits an Adidas Yeezy 350). "Other" is
 * exact only, because the word appears in too many unrelated descriptions.
 */
export function listingMatchesBrandChip(p: {
  brand?: string; subCategory?: string; title?: string; model?: string;
  manufacturer?: string; description?: string; keywords?: unknown;
  hay?: string;
}, option: string): boolean {
  if (eq(p.brand, option) || eq(p.subCategory, option)) return true;
  if (normalizeKey(option) === 'other') return false;
  if (p.hay) return textHas(p.hay, option);
  const kw = Array.isArray(p.keywords) ? p.keywords.map(String).join(' ') : String(p.keywords || '');
  const hay = [p.title, p.brand, p.model, p.subCategory, p.manufacturer, kw, p.description]
    .filter((v) => v != null && v !== '').map(String).join(' ').toLowerCase();
  return textHas(hay, option);
}

export function brandOptionMatches(row: FilterSourceRow, option: string): boolean {
  return listingMatchesBrandChip(row, option);
}

/** Card sub-category chips set only `subCategory`, so availability is exact. */
export function subCategoryOptionMatches(row: FilterSourceRow, option: string): boolean {
  return eq(row.subCategory, option);
}

export function manufacturerOptionMatches(row: FilterSourceRow, option: string): boolean {
  return eq(row.manufacturer, option);
}

/**
 * Model filter: every word of the option appears as a whole word in the
 * model or title. "Yeezy 350" therefore matches "Yeezy Boost 350 V2", and
 * "Air Jordan 1" does not match "Air Jordan 11".
 */
export function modelTextMatches(model: string | undefined, title: string | undefined, option: string): boolean {
  const hay = `${model || ''} ${title || ''}`.toLowerCase();
  const tokens = normalizeKey(option).split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => textHas(hay, token));
}

export function modelOptionMatches(row: FilterSourceRow, option: string): boolean {
  return modelTextMatches(row.model, row.title, option);
}

export function conditionOptionMatches(row: FilterSourceRow, option: string): boolean {
  return eq(row.condition, option);
}

export function gradingCompanyOptionMatches(row: FilterSourceRow, option: string): boolean {
  return eq(row.gradingCompany, option);
}

/** Same rules as getProducts for chips like "PSA 10", "BGS 9.5" and "Raw". */
export function gradeOptionMatches(row: FilterSourceRow, option: string): boolean {
  const rawGrade = String(row.grade || '').trim();
  const isRaw = !rawGrade || /^raw$/i.test(rawGrade);
  const gradeCo = (rawGrade.match(/^(PSA|BGS|CGC|SGC)/i)?.[1] || row.gradingCompany || '').toUpperCase();
  const gradeNum = rawGrade.replace(/^(PSA|BGS|CGC|SGC)\s*/i, '').trim();
  const target = option.trim();
  if (/^raw$/i.test(target)) return isRaw && !row.gradingCompany;
  if (isRaw) return false;
  const targetCo = (target.match(/^(PSA|BGS|CGC|SGC)/i)?.[1] || '').toUpperCase();
  const targetNum = target.replace(/^(PSA|BGS|CGC|SGC)\s*/i, '').trim();
  if (targetNum !== gradeNum) return false;
  return !targetCo || !gradeCo || targetCo === gradeCo;
}

/** Whole-word league match so "NBA" does not light up for a WNBA-only catalogue. */
export function leagueOptionMatches(row: FilterSourceRow, option: string): boolean {
  return textHas(row.hay, option);
}

export function teamOptionMatches(row: FilterSourceRow, option: string): boolean {
  const aliases = aliasesForTeamFilter(option);
  return aliases.some((a) => row.hay.includes(a));
}

/** Player filter searches title, description and sub-category (the `player` field is included in hay). */
export function playerOptionMatches(row: FilterSourceRow, option: string): boolean {
  return row.hay.includes(normalizeKey(option));
}

export function dealTierMatches(row: FilterSourceRow, option: string): boolean {
  return eq(row.multiCardTier, option);
}

export function sizeGenderMatches(row: FilterSourceRow, gender: string): boolean {
  if (!gender || gender === 'all') return true;
  const isWomens = /\b(women'?s?|womens|wmns|wms)\b/.test(row.hay);
  const isKids = /\b(kids?'?|gs|ps|td|toddler|youth|grade school|preschool|infant)\b/.test(row.hay);
  if (gender === 'women') return isWomens;
  if (gender === 'kids') return isKids;
  if (gender === 'men') return !isWomens && !isKids;
  return false;
}

function anyMatch(rows: FilterSourceRow[], option: string, test: (row: FilterSourceRow, option: string) => boolean): boolean {
  return rows.some((row) => test(row, option));
}

function present(rows: FilterSourceRow[], options: readonly string[], test: (row: FilterSourceRow, option: string) => boolean): string[] {
  return options.filter((option) => anyMatch(rows, option, test)).map(normalizeKey);
}

export function computeAvailability(rows: FilterSourceRow[], ctx: FilterContext): FilterAvailability {
  const scoped = rowsForContext(rows, ctx);
  const sizes = new Set(scoped.map((r) => r.size).filter((s): s is string => !!s).map((s) => normalizeSize(s)));
  const categories = DEFAULT_FILTER_CATEGORIES.filter((c) =>
    scoped.some((r) => normalizeCategory(r.category) === c || facetCategory(r.category) === facetCategory(c)),
  ).map(normalizeKey);
  const priceChips = QUICK_PRICES.filter((p) => scoped.some((r) => r.price >= p.value[0] && r.price <= p.value[1])).map((p) => p.id);
  const sizeGenders = SIZE_GENDERS
    .map((g) => g.value)
    .filter((g) => g !== 'all' && scoped.some((r) => sizeGenderMatches(r, g)));

  const extras = deriveExtras(scoped);
  const keys = (list: string[]) => list.map(normalizeKey);

  return {
    brands: [...present(scoped, SNEAKER_BRANDS, brandOptionMatches), ...keys(extras.brands)],
    sizes: [...DEFAULT_SIZES.filter((s) => sizes.has(normalizeSize(s))).map((s) => normalizeSize(s)), ...extras.sizes],
    conditions: present(scoped, DEFAULT_SNEAKER_CONDITIONS, conditionOptionMatches),
    categories,
    subCategories: [...present(scoped, CARD_SUB_CATEGORIES, subCategoryOptionMatches), ...keys(extras.subCategories)],
    manufacturers: [...present(scoped, CARD_MANUFACTURERS, manufacturerOptionMatches), ...keys(extras.manufacturers)],
    models: [...present(scoped, POPULAR_SNEAKER_MODELS, modelOptionMatches), ...keys(extras.models)],
    gradingCompanies: [...present(scoped, GRADING_COMPANIES, gradingCompanyOptionMatches), ...keys(extras.gradingCompanies)],
    grades: present(scoped, CARD_GRADES, gradeOptionMatches),
    leagues: present(scoped, BASKETBALL_LEAGUES, leagueOptionMatches),
    teams: present(scoped, TEAM_FILTERS.map((t) => t.value), teamOptionMatches),
    players: [...present(scoped, POPULAR_PLAYERS, playerOptionMatches), ...keys(extras.players)],
    dealTiers: present(scoped, DEAL_TIERS.map((t) => t.value), dealTierMatches),
    priceChips,
    sizeGenders,
    extras,
  };
}

/** Sizes worth offering as a chip: whole or half US sizes from 1 to 18. */
function isPlainShoeSize(size: string): boolean {
  if (!/^\d{1,2}(\.5)?$/.test(size)) return false;
  const n = Number(size);
  return n >= 1 && n <= 18;
}

/**
 * New options from the section's live listings. Shoe facets (brand, model,
 * size) only look at non-card listings and card facets only at cards, so e.g.
 * a card's "Panini" brand never becomes a sneaker brand. Rows are already
 * scoped to one storefront, so coin and Pokémon values never reach the main
 * site (and the reverse).
 */
export function deriveExtras(scoped: FilterSourceRow[]): FilterExtras {
  const kindOf = (r: FilterSourceRow) => facetCategory(r.category);
  const shoeRows = scoped.filter((r) => kindOf(r) !== 'cards' && kindOf(r) !== 'coins');
  const cardRows = scoped.filter((r) => kindOf(r) === 'cards');
  const gradedRows = scoped.filter((r) => kindOf(r) === 'cards' || kindOf(r) === 'coins');
  const sneakerRows = shoeRows.filter((r) => kindOf(r) === 'sneakers');

  const curatedSizes = new Set(DEFAULT_SIZES.map((s) => normalizeSize(s)));
  const sizeValues = new Set(
    sneakerRows.map((r) => r.size).filter((s): s is string => !!s).map((s) => normalizeSize(s)),
  );
  const sizes = [...sizeValues]
    .filter((s) => isPlainShoeSize(s) && !curatedSizes.has(s))
    .sort((a, b) => Number(a) - Number(b))
    .slice(0, EXTRA_OPTION_LIMITS.sizes);

  return {
    brands: deriveExtraOptions({
      values: shoeRows.map((r) => r.brand),
      curated: SNEAKER_BRANDS,
      limit: EXTRA_OPTION_LIMITS.brands,
    }),
    models: deriveExtraOptions({
      values: sneakerRows.map((r) => r.model),
      curated: POPULAR_SNEAKER_MODELS,
      limit: EXTRA_OPTION_LIMITS.models,
      // A model has to read like a model ("Gel-Kayano 14"), not just a brand name.
      accept: (v) => !SNEAKER_BRANDS.some((b) => normalizeKey(b) === normalizeKey(v)),
    }),
    sizes,
    subCategories: deriveExtraOptions({
      values: cardRows.map((r) => r.subCategory),
      curated: CARD_SUB_CATEGORIES,
      limit: EXTRA_OPTION_LIMITS.subCategories,
    }),
    manufacturers: deriveExtraOptions({
      values: cardRows.map((r) => r.manufacturer),
      curated: CARD_MANUFACTURERS,
      limit: EXTRA_OPTION_LIMITS.manufacturers,
    }),
    gradingCompanies: deriveExtraOptions({
      values: gradedRows.map((r) => r.gradingCompany),
      curated: GRADING_COMPANIES,
      limit: EXTRA_OPTION_LIMITS.gradingCompanies,
      // Grading companies are acronyms (PSA, BGS, HGA, TAG...).
      label: (best) => (best.length <= 5 ? best.toUpperCase() : best),
    }),
    players: deriveExtraOptions({
      values: cardRows.map((r) => r.player),
      curated: POPULAR_PLAYERS,
      limit: EXTRA_OPTION_LIMITS.players,
    }),
  };
}

/** Curated list plus this section's derived extras (curated order and labels first). */
export function withExtras(
  curated: readonly string[],
  availability: FilterAvailability | null | undefined,
  key: keyof FilterExtras,
): string[] {
  const extras = availability?.extras?.[key];
  if (key === 'sizes') {
    return mergeOptions(curated, extras).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  }
  return mergeOptions(curated, extras);
}


export function storefrontFromFilters(filters: {
  includePokemon?: boolean;
  tcgOnly?: boolean;
  coinsOnly?: boolean;
  category?: string | null;
  storefront?: string | null;
}): FilterStorefront {
  if (filters.storefront === 'coins' || filters.storefront === 'pokemon') return filters.storefront;
  if (filters.coinsOnly) return 'coins';
  if (filters.includePokemon || filters.tcgOnly) return 'pokemon';
  return 'basketball';
}

/**
 * Options to render. `availability` is null/undefined when the live lists
 * failed to load, in which case the static list is shown unchanged.
 * Already-selected values (e.g. from the URL) stay visible so they can be cleared.
 */
export function visibleOptions(
  all: readonly string[],
  available: readonly string[] | null | undefined,
  selected: readonly string[] = [],
  normalize: (value: string) => string = normalizeKey,
): string[] {
  const selectedKeys = selected.map(normalize).filter(Boolean);
  const keepSelected = (value: string) => selectedKeys.includes(normalize(value));
  if (!available) {
    const out = [...all];
    for (const s of selected) if (s && !out.some((o) => normalize(o) === normalize(s))) out.push(s);
    return out;
  }
  const avail = new Set(available.map(normalize));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const opt of all) {
    const k = normalize(opt);
    if (avail.has(k) || keepSelected(opt)) {
      out.push(opt);
      seen.add(k);
    }
  }
  for (const s of selected) {
    const k = normalize(s);
    if (s && !seen.has(k)) {
      out.push(s);
      seen.add(k);
    }
  }
  return out;
}

export function visiblePriceChips(
  available: readonly string[] | null | undefined,
  selectedRange?: [number, number] | null,
): typeof QUICK_PRICES {
  const selectedId = selectedRange ? `${selectedRange[0]}-${selectedRange[1]}` : null;
  if (!available) return QUICK_PRICES;
  return QUICK_PRICES.filter((p) => available.includes(p.id) || p.id === selectedId);
}

export function optionIsAvailable(
  available: readonly string[] | null | undefined,
  value: string,
  normalize: (value: string) => string = normalizeKey,
): boolean {
  if (!available) return true;
  const k = normalize(value);
  return available.some((x) => normalize(x) === k);
}
