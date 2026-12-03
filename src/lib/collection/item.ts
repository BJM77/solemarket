/**
 * My Collection: a signed-in customer's private record of the cards they own.
 * Stored at users/{uid}/collection/{itemId} (owner-only; written by server actions).
 * Pure helpers only (no Firebase), so they can be unit tested and shared by client and server.
 */
import { buildDraftFields, type IdentityExtras } from '@/lib/autocard/draft';
import type { CardIdentity } from '@/lib/autocard/ebay';

export const COLLECTION_STATUSES = ['owned', 'for-sale', 'sold'] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];
export type CollectionSource = 'manual' | 'autofast' | 'samcam' | 'import';

export interface ValuePoint {
  /** ISO date-time of the check. */
  date: string;
  low: number | null;
  mid: number | null;
  high: number | null;
  /** e.g. "price-check" (eBay sold, Benched sales, TCG prices). */
  source: string;
  sampleSize?: number;
  confidence?: string;
}

export interface CollectionItemFields {
  title: string;
  player: string;
  year: number | null;
  set: string;
  cardNumber: string;
  parallel: string;
  gradingCompany: string;
  grade: string;
  condition: string;
  brand: string;
  category: string;
  subCategory: string;
  description: string;
  frontImageUrl: string;
  backImageUrl: string;
  captureOriginalUrls: string[];
  purchasePrice: number | null;
  purchaseDate: string;
  quantity: number;
  notes: string;
  tags: string[];
}

export interface CollectionItem extends CollectionItemFields {
  id: string;
  ownerId: string;
  status: CollectionStatus;
  listingId: string | null;
  lastValue: ValuePoint | null;
  valueHistory: ValuePoint[];
  source: CollectionSource;
  /** ISO strings (serialised for the client). */
  createdAt: string | null;
  updatedAt: string | null;
  soldAt?: string | null;
  legacyProductId?: string | null;
}

export const MAX_TAGS = 12;
export const MAX_HISTORY = 60;
export const DEFAULT_CATEGORY = 'Collector Cards';
export const GRADERS = ['Raw', 'PSA', 'BGS', 'CGC', 'SGC'] as const;
export const CONDITIONS = ['Mint', 'Near Mint', 'Excellent', 'Very Good', 'Good', 'Played', 'Used'] as const;

const str = (v: unknown, max = 200) => (v == null ? '' : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max));
const num = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Only Firebase Storage download URLs (the app's own uploads) are accepted as images. */
export function isAllowedImageUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 2000) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))) return false;
    return u.hostname === 'firebasestorage.googleapis.com' || u.hostname === 'storage.googleapis.com'
      || u.hostname.endsWith('.firebasestorage.app') || u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
}

export function normaliseTags(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  const out = new Set<string>();
  for (const t of raw) {
    const s = str(t, 30).toLowerCase().replace(/\s+/g, ' ');
    if (s) out.add(s);
    if (out.size >= MAX_TAGS) break;
  }
  return [...out];
}

/** Clean user/AI input into storable fields. Unknown keys are dropped; bad values become blanks. */
export function sanitizeCollectionInput(input: Record<string, unknown>): CollectionItemFields {
  const year = num(input.year);
  const qty = num(input.quantity);
  const purchase = num(input.purchasePrice);
  const date = str(input.purchaseDate, 10);
  const grader = str(input.gradingCompany, 10).toUpperCase();
  const front = isAllowedImageUrl(input.frontImageUrl) ? input.frontImageUrl : '';
  const back = isAllowedImageUrl(input.backImageUrl) ? input.backImageUrl : '';
  const originals = Array.isArray(input.captureOriginalUrls) ? input.captureOriginalUrls.filter(isAllowedImageUrl).slice(0, 4) : [];
  const fields: CollectionItemFields = {
    title: str(input.title, 140),
    player: str(input.player, 100),
    year: year != null && year >= 1800 && year <= 2100 ? Math.trunc(year) : null,
    set: str(input.set, 100),
    cardNumber: str(input.cardNumber, 30).replace(/^#/, ''),
    parallel: str(input.parallel, 100),
    gradingCompany: grader && grader !== 'RAW' ? grader : 'Raw',
    grade: str(input.grade, 10),
    condition: str(input.condition, 40),
    brand: str(input.brand, 60),
    category: str(input.category, 60) || DEFAULT_CATEGORY,
    subCategory: str(input.subCategory, 60),
    description: str(input.description, 2000),
    frontImageUrl: front,
    backImageUrl: back,
    captureOriginalUrls: originals,
    purchasePrice: purchase != null && purchase >= 0 && purchase < 10_000_000 ? Math.round(purchase * 100) / 100 : null,
    purchaseDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    quantity: qty != null && qty >= 1 ? Math.min(9999, Math.trunc(qty)) : 1,
    notes: str(input.notes, 2000),
    tags: normaliseTags(input.tags),
  };
  if (fields.gradingCompany === 'Raw') fields.grade = '';
  if (!fields.title) fields.title = buildCollectionTitle(fields) || 'Untitled card';
  return fields;
}

/** "2023 Panini Prizm Victor Wembanyama #136 Silver PSA 10" from the item's fields. */
export function buildCollectionTitle(f: Partial<CollectionItemFields>): string {
  const parts = [f.year ? String(f.year) : '', f.brand, f.set, f.player, f.cardNumber ? `#${f.cardNumber}` : '', f.parallel,
    f.gradingCompany && f.gradingCompany !== 'Raw' && f.grade ? `${f.gradingCompany} ${f.grade}` : ''];
  const seen = new Set<string>();
  const words: string[] = [];
  for (const p of parts) {
    for (const w of String(p || '').split(/\s+/).filter(Boolean)) {
      const k = w.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      words.push(w);
    }
  }
  return words.join(' ').slice(0, 140);
}

/** Map an AI card identity (Autofast / manual add auto-fill) to collection fields. */
export function identityToCollectionFields(identity: (CardIdentity & IdentityExtras) | null): Partial<CollectionItemFields> {
  if (!identity) return {};
  const d = buildDraftFields(identity);
  const out: Partial<CollectionItemFields> = {
    title: d.title && d.title !== 'Card (AutoCard draft)' ? d.title : '',
    player: d.player || '',
    year: typeof d.year === 'number' ? d.year : null,
    set: d.model || '',
    cardNumber: d.cardNumber || '',
    parallel: d.parallel || '',
    gradingCompany: d.gradingCompany || 'Raw',
    grade: d.grade || '',
    condition: d.condition || '',
    brand: d.brand || '',
    category: d.category || DEFAULT_CATEGORY,
    subCategory: d.subCategory || '',
    description: d.description || '',
  };
  return out;
}

/** SamCam review fields -> collection fields. */
export function samcamToCollectionFields(r: {
  cardName?: string; setName?: string; cardNumber?: string; year?: number; condition?: string;
  manufacturer?: string; subCategory?: string; description?: string; rarity?: string; price?: number;
  frontUrl?: string; backUrl?: string;
}): Record<string, unknown> {
  return {
    title: r.cardName || '',
    player: r.cardName || '',
    set: r.setName || '',
    cardNumber: r.cardNumber || '',
    year: r.year ?? null,
    condition: r.condition || '',
    brand: r.manufacturer || '',
    subCategory: r.subCategory || '',
    description: r.description || '',
    parallel: r.rarity || '',
    frontImageUrl: r.frontUrl || '',
    backImageUrl: r.backUrl || '',
  };
}

/** Search text for a value check: the title plus the card number when the title lacks it. */
export function buildValueQuery(f: Partial<CollectionItemFields>): string {
  const base = (f.title || buildCollectionTitle(f) || '').trim();
  const n = (f.cardNumber || '').trim();
  return (n && !base.includes(n) ? `${base} #${n}` : base).slice(0, 140);
}

export function appendValuePoint(history: ValuePoint[] | undefined, point: ValuePoint, max = MAX_HISTORY): ValuePoint[] {
  const list = Array.isArray(history) ? history.filter((p) => p && typeof p.date === 'string') : [];
  return [...list, point].sort((a, b) => a.date.localeCompare(b.date)).slice(-max);
}

export type Trend = { direction: 'up' | 'down' | 'flat'; pct: number } | null;

/** Change from the previous check with a mid value to the latest. Under 2% counts as flat. */
export function valueTrend(history: ValuePoint[] | undefined): Trend {
  const pts = (history || []).filter((p) => typeof p.mid === 'number' && (p.mid as number) > 0);
  if (pts.length < 2) return null;
  const prev = pts[pts.length - 2].mid as number;
  const last = pts[pts.length - 1].mid as number;
  const pct = Math.round(((last - prev) / prev) * 1000) / 10;
  return { direction: Math.abs(pct) < 2 ? 'flat' : pct > 0 ? 'up' : 'down', pct };
}

/** Mid values for a sparkline, oldest first. */
export function sparklinePoints(history: ValuePoint[] | undefined, max = 12): number[] {
  return (history || []).map((p) => p.mid).filter((m): m is number => typeof m === 'number' && m > 0).slice(-max);
}

export interface CollectionTotals { count: number; cards: number; estimatedValue: number; costBasis: number; valued: number }

/** Totals over items still owned or for sale (sold cards are excluded). */
export function collectionTotals(items: Pick<CollectionItem, 'status' | 'quantity' | 'lastValue' | 'purchasePrice'>[]): CollectionTotals {
  const t: CollectionTotals = { count: 0, cards: 0, estimatedValue: 0, costBasis: 0, valued: 0 };
  for (const i of items) {
    if (i.status === 'sold') continue;
    const q = Math.max(1, Number(i.quantity) || 1);
    t.count += 1;
    t.cards += q;
    const mid = i.lastValue?.mid;
    if (typeof mid === 'number' && mid > 0) { t.estimatedValue += mid * q; t.valued += 1; }
    if (typeof i.purchasePrice === 'number' && i.purchasePrice > 0) t.costBasis += i.purchasePrice * q;
  }
  t.estimatedValue = Math.round(t.estimatedValue * 100) / 100;
  t.costBasis = Math.round(t.costBasis * 100) / 100;
  return t;
}

export type CollectionSort = 'newest' | 'oldest' | 'value-desc' | 'value-asc' | 'name' | 'year';
export interface CollectionFilter { q?: string; status?: CollectionStatus | 'all'; category?: string; tag?: string; sort?: CollectionSort }

export function filterAndSortItems<T extends CollectionItem>(items: T[], f: CollectionFilter = {}): T[] {
  const q = (f.q || '').trim().toLowerCase();
  const words = q ? q.split(/\s+/) : [];
  const out = items.filter((i) => {
    if (f.status && f.status !== 'all' && i.status !== f.status) return false;
    if (f.category && f.category !== 'all' && (i.subCategory || i.category) !== f.category) return false;
    if (f.tag && f.tag !== 'all' && !i.tags.includes(f.tag)) return false;
    if (!words.length) return true;
    const hay = [i.title, i.player, i.set, i.brand, i.cardNumber, i.parallel, i.gradingCompany, i.grade, i.notes, String(i.year ?? ''), ...i.tags].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const val = (i: CollectionItem) => (typeof i.lastValue?.mid === 'number' ? i.lastValue.mid : -1);
  const time = (i: CollectionItem) => (i.createdAt ? Date.parse(i.createdAt) || 0 : 0);
  const sorters: Record<CollectionSort, (a: T, b: T) => number> = {
    newest: (a, b) => time(b) - time(a),
    oldest: (a, b) => time(a) - time(b),
    'value-desc': (a, b) => val(b) - val(a),
    'value-asc': (a, b) => val(a) - val(b),
    name: (a, b) => a.title.localeCompare(b.title),
    year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
  };
  return out.sort(sorters[f.sort || 'newest']);
}

/** Per-item value check throttle: one check per item every 10 minutes. */
export const ITEM_CHECK_MIN_MS = 10 * 60_000;
/** "Check all" skips cards checked in the last 6 hours. */
export const CHECK_ALL_SKIP_MS = 6 * 3600_000;
/** "Check all" handles at most this many cards per run. */
export const CHECK_ALL_MAX = 25;

export function msUntilNextCheck(lastValue: ValuePoint | null | undefined, now = Date.now(), minMs = ITEM_CHECK_MIN_MS): number {
  if (!lastValue?.date) return 0;
  const at = Date.parse(lastValue.date);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, at + minMs - now);
}

/** Which items "Check all" should value now: unsold, no check in CHECK_ALL_SKIP_MS, oldest check first. */
export function pickItemsForCheckAll<T extends Pick<CollectionItem, 'id' | 'status' | 'lastValue'>>(items: T[], now = Date.now(), max = CHECK_ALL_MAX): T[] {
  return items
    .filter((i) => i.status !== 'sold' && msUntilNextCheck(i.lastValue, now, CHECK_ALL_SKIP_MS) === 0)
    .sort((a, b) => (Date.parse(a.lastValue?.date || '') || 0) - (Date.parse(b.lastValue?.date || '') || 0))
    .slice(0, max);
}

/** Round a suggested asking price to a sensible step (whole dollars, 50c under $10). */
export function suggestedAskingPrice(item: Pick<CollectionItem, 'lastValue'>): number {
  const mid = item.lastValue?.mid;
  if (typeof mid !== 'number' || !(mid > 0)) return 0;
  return mid < 10 ? Math.max(0.5, Math.round(mid * 2) / 2) : Math.round(mid);
}

/** Draft listing fields from a collection item ("Mark for sale"). Front image first, then back. */
export function itemToListingFields(item: CollectionItem): Record<string, unknown> {
  const slabbed = item.gradingCompany && item.gradingCompany !== 'Raw' && item.grade;
  const imageUrls = [item.frontImageUrl, item.backImageUrl].filter(Boolean);
  const keywords = [item.player, item.brand, item.set, item.parallel, ...item.tags].map((k) => String(k || '').toLowerCase()).filter(Boolean);
  const out: Record<string, unknown> = {
    title: item.title || buildCollectionTitle(item) || 'Trading card',
    price: suggestedAskingPrice(item),
    category: item.category || DEFAULT_CATEGORY,
    subCategory: item.subCategory || undefined,
    condition: slabbed ? `${item.gradingCompany} ${item.grade}` : item.condition || 'Used',
    brand: item.brand || undefined,
    manufacturer: item.brand || undefined,
    model: item.set || undefined,
    year: item.year ?? undefined,
    cardNumber: item.cardNumber || undefined,
    player: item.player || undefined,
    parallel: item.parallel || undefined,
    gradingCompany: slabbed ? item.gradingCompany : 'Raw',
    grade: slabbed ? item.grade : undefined,
    description: item.description || (item.title ? `${item.title}. Photos are of the actual card.` : undefined),
    keywords: [...new Set(keywords)].slice(0, 12),
    quantity: Math.max(1, item.quantity || 1),
    imageUrls,
    ...(item.captureOriginalUrls?.length ? { captureOriginalUrls: item.captureOriginalUrls } : {}),
    isReverseBidding: false,
    autoRepricingEnabled: false,
    isVault: false,
    collectionItemId: item.id,
  };
  Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
  return out;
}

/**
 * Lazy sync with the linked listing (run when the owner opens their collection).
 * `listing` is null when the listing doc no longer exists, undefined when unknown.
 */
export function statusFromListing(current: CollectionStatus, listing: { status?: string } | null | undefined): { status: CollectionStatus; unlink: boolean } {
  if (current !== 'for-sale' || listing === undefined) return { status: current, unlink: false };
  if (listing === null || listing.status === 'deleted') return { status: 'owned', unlink: true };
  if (listing.status === 'sold') return { status: 'sold', unlink: false };
  return { status: current, unlink: false };
}

/** Plain message for a Firestore/permission error so the page never just breaks. */
export function friendlyCollectionError(e: unknown): string {
  const msg = String((e as any)?.message || e || '');
  const code = String((e as any)?.code ?? '');
  if (/permission|PERMISSION_DENIED|insufficient/i.test(msg) || code === '7' || code === 'permission-denied') {
    return 'My Collection is not switched on for this site yet (database rules still need deploying). Your cards are safe; try again later.';
  }
  if (/Unauthorized|Authentication required/i.test(msg)) return 'Please sign in again to see your collection.';
  return msg || 'Something went wrong. Please try again.';
}

/** Bucket and object path from a Firebase Storage download URL, or null. */
export function parseStorageDownloadUrl(url: string): { bucket: string; path: string } | null {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!m) return null;
    const path = decodeURIComponent(m[2]);
    if (!path || path.includes('..')) return null;
    return { bucket: m[1], path };
  } catch {
    return null;
  }
}

/** User-owned storage path for a collection photo (under products/{uid}/, which storage.rules already allows). */
export function collectionImagePath(uid: string, itemId: string, side: 'front' | 'back', now = Date.now()): string {
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '');
  return `products/${safe(uid)}/collection/${safe(itemId)}-${now}-${side}.jpg`;
}
