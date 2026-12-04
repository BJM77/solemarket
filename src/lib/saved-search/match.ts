/** Saved-search criteria and matching (pure, unit tested). */
import { CATEGORY_MAPPING } from '@/lib/constants/marketplace';

export interface SavedSearchCriteria {
  q?: string;
  category?: string;
  subCategory?: string;
  brand?: string;
  sizes?: string[];
  conditions?: string[];
  priceRange?: [number, number];
  verifiedOnly?: boolean;
  /** Card wants (t305): player name words, set and parallel words, a year range, grading. */
  player?: string;
  setName?: string;
  parallel?: string;
  yearRange?: [number, number];
  gradingCompanies?: string[];
  grades?: string[];
}

export interface MatchableProduct {
  title?: string;
  brand?: string;
  manufacturer?: string;
  category?: string;
  subCategory?: string;
  size?: string | number;
  condition?: string;
  price?: number;
  isVerified?: boolean;
  keywords?: string[];
  status?: string;
  player?: string;
  year?: number | string;
  gradingCompany?: string;
  grade?: string | number;
  setName?: string;
  set?: string;
  parallel?: string;
  description?: string;
}

const norm = (s: unknown) => String(s ?? '').toLowerCase().trim();
/** "Trading Cards" / "Cards" / "collector-cards" all mean Collector Cards. */
const normCategory = (s: unknown) => norm(CATEGORY_MAPPING[String(s ?? '').trim()] ?? s);

/** Every query word must appear in the title/brand/keywords. */
export function matchesSavedSearch(p: MatchableProduct, c: SavedSearchCriteria): boolean {
  if (p.status && p.status !== 'available') return false;
  if (c.category && normCategory(p.category) !== normCategory(c.category)) return false;
  if (c.subCategory && norm(p.subCategory) !== norm(c.subCategory)) return false;
  if (c.brand && norm(p.brand) !== norm(c.brand) && norm(p.manufacturer) !== norm(c.brand)) return false;
  if (c.sizes?.length && !c.sizes.map(norm).includes(norm(p.size))) return false;
  if (c.conditions?.length && !c.conditions.map(norm).includes(norm(p.condition))) return false;
  if (c.verifiedOnly && !p.isVerified) return false;
  if (c.priceRange) {
    const price = Number(p.price);
    if (!(price >= c.priceRange[0] && price <= c.priceRange[1])) return false;
  }
  const hay = [p.title, p.brand, p.manufacturer, p.player, p.setName, p.set, p.parallel, ...(Array.isArray(p.keywords) ? p.keywords : [])].map(norm).join(' ');
  const allWords = (text?: string) => words(text).every((w) => hay.includes(w));
  if (c.q && c.q.trim() && !allWords(c.q)) return false;
  if (c.player && !allWords(c.player)) return false;
  if (c.setName && !allWords(c.setName)) return false;
  if (c.parallel && !allWords(c.parallel)) return false;
  if (c.yearRange) {
    const y = productYear(p);
    if (y === null || y < c.yearRange[0] || y > c.yearRange[1]) return false;
  }
  if (c.gradingCompanies?.length) {
    const co = gradingCompanyOf(p);
    if (!c.gradingCompanies.map(norm).includes(co)) return false;
  }
  if (c.grades?.length) {
    const g = gradeOf(p);
    if (g === null || !c.grades.map((x) => norm(x).replace(/^(psa|bgs|cgc|sgc)\s*/, '')).includes(g)) return false;
  }
  return true;
}

const words = (text?: string) => norm(text).split(/[\s/]+/).map((w) => w.replace(/^[#(]+|[),.]+$/g, '')).filter(Boolean);

/** Year from the listing field, or a 4-digit season/year in the title ("2023-24 Prizm" -> 2023). */
export function productYear(p: MatchableProduct): number | null {
  const y = Number(p.year);
  if (Number.isFinite(y) && y >= 1900 && y <= 2100) return Math.trunc(y);
  const m = String(p.title || '').match(/\b(19[0-9]{2}|20[0-9]{2})\b/);
  return m ? Number(m[1]) : null;
}

const GRADERS = ['psa', 'bgs', 'cgc', 'sgc', 'tag', 'beckett'];

/** "psa" / "bgs" / ... or "raw" when the listing isn't graded. */
export function gradingCompanyOf(p: MatchableProduct): string {
  const f = norm(p.gradingCompany);
  if (f && f !== 'raw' && f !== 'none' && f !== 'ungraded') return f === 'beckett' ? 'bgs' : f;
  const m = norm(p.title).match(new RegExp(`\\b(${GRADERS.join('|')})\\s*(?:gem\\s*mint\\s*|mint\\s*)?\\d`));
  if (m) return m[1] === 'beckett' ? 'bgs' : m[1];
  return 'raw';
}

/** Numeric grade as a string ("10", "9.5") from the field or a "PSA 10" in the title. */
export function gradeOf(p: MatchableProduct): string | null {
  const f = norm(p.grade).match(/(\d+(?:\.\d)?)/);
  if (f) return String(Number(f[1]));
  const m = norm(p.title).match(new RegExp(`\\b(?:${GRADERS.join('|')})\\s*(?:gem\\s*mint\\s*|mint\\s*)?(\\d+(?:\\.\\d)?)\\b`));
  return m ? String(Number(m[1])) : null;
}

/** Strip unknown keys and clamp values from URL/search params into storable criteria. */
export function sanitizeCriteria(input: Record<string, any>): SavedSearchCriteria {
  const str = (v: any, max = 100) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const arr = (v: any) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : [])
    .map((x: any) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 20);
  const out: SavedSearchCriteria = {
    q: str(input.q, 120),
    category: str(input.category),
    subCategory: str(input.subCategory),
    brand: str(input.brand),
    sizes: arr(input.sizes),
    conditions: arr(input.conditions),
    verifiedOnly: input.verifiedOnly === true || input.verifiedOnly === 'true' || undefined,
    player: str(input.player, 80),
    setName: str(input.setName, 80),
    parallel: str(input.parallel, 60),
    gradingCompanies: arr(input.gradingCompanies).map((g: string) => g.toUpperCase()).filter((g: string) => /^(PSA|BGS|CGC|SGC|TAG|RAW)$/.test(g)),
    grades: arr(input.grades).filter((g: string) => /^\d{1,2}(\.5)?$/.test(g) && Number(g) <= 10),
  };
  const range = (v: any): [number, number] | null => {
    const r = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : null;
    if (!r || r.length !== 2 || r.some((n: any) => n === '' || n === null || isNaN(Number(n)))) return null;
    const a = Number(r[0]), b = Number(r[1]);
    return a <= b ? [a, b] : [b, a];
  };
  const pr = range(input.priceRange);
  if (pr) out.priceRange = pr;
  const maxPrice = Number(input.maxPrice);
  if (input.maxPrice !== undefined && input.maxPrice !== '' && Number.isFinite(maxPrice) && maxPrice > 0) out.priceRange = [out.priceRange?.[0] ?? 0, maxPrice];
  const yr = input.year !== undefined && input.year !== '' && /^\d{4}$/.test(String(input.year).trim()) ? [Number(input.year), Number(input.year)] : range(input.yearRange);
  if (yr && yr[0] >= 1900 && yr[1] <= 2100) out.yearRange = yr as [number, number];
  if (!out.sizes?.length) delete out.sizes;
  if (!out.conditions?.length) delete out.conditions;
  if (!out.gradingCompanies?.length) delete out.gradingCompanies;
  if (!out.grades?.length) delete out.grades;
  for (const k of Object.keys(out) as (keyof SavedSearchCriteria)[]) if (out[k] === undefined) delete out[k];
  return out;
}

export function describeCriteria(c: SavedSearchCriteria): string {
  const yr = c.yearRange && (c.yearRange[0] === c.yearRange[1] ? String(c.yearRange[0]) : `${c.yearRange[0]}-${c.yearRange[1]}`);
  const grading = c.gradingCompanies?.length || c.grades?.length
    ? [c.gradingCompanies?.join('/'), c.grades?.length && c.grades.join('/')].filter(Boolean).join(' ') : undefined;
  const price = c.priceRange && (c.priceRange[0] > 0 ? `$${c.priceRange[0]}-$${c.priceRange[1]}` : `under $${c.priceRange[1]}`);
  const bits = [c.player, yr, c.setName, c.parallel, c.q && `"${c.q}"`, c.brand, c.category, c.subCategory, c.sizes?.length && `size ${c.sizes.join('/')}`,
    c.conditions?.length && c.conditions.join('/'), grading, price, c.verifiedOnly && 'verified'];
  return bits.filter(Boolean).join(' · ') || 'All listings';
}

export function criteriaToQueryString(c: SavedSearchCriteria): string {
  const p = new URLSearchParams();
  // Browse has no set/parallel filter: those words go in the keyword search.
  const q = [c.q, c.setName, c.parallel].filter(Boolean).join(' ');
  if (q) p.set('q', q);
  if (c.player) p.set('player', c.player);
  if (c.yearRange) p.set('yearRange', c.yearRange.join(','));
  if (c.gradingCompanies?.length) p.set('gradingCompanies', c.gradingCompanies.join(','));
  if (c.grades?.length) p.set('grades', c.grades.join(','));
  if (c.category) p.set('category', c.category);
  if (c.subCategory) p.set('subCategory', c.subCategory);
  if (c.brand) p.set('brand', c.brand);
  if (c.sizes?.length) p.set('sizes', c.sizes.join(','));
  if (c.conditions?.length) p.set('conditions', c.conditions.join(','));
  if (c.priceRange) p.set('priceRange', c.priceRange.join(','));
  if (c.verifiedOnly) p.set('verifiedOnly', 'true');
  return p.toString();
}
