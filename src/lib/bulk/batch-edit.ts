/**
 * Batch edit + bulk publish helpers for the draft review grid (/sell/drafts-review).
 *
 * Pure and client-safe: the review grid uses these for the preview / skip report, and the
 * server action (src/app/actions/seller/draft-batch.ts) uses the same validation and update
 * builder so the browser can never write a field or value the server wouldn't accept.
 */

export const BATCH_TIERS = ['bronze', 'silver', 'gold'] as const;
export type BatchTier = typeof BATCH_TIERS[number];

/** Default percent-off steps when multi-buy is switched on and the listing has none yet. */
export const DEFAULT_MULTIBUY_STEPS = [
  { minQuantity: 2, discountPercent: 5 },
  { minQuantity: 5, discountPercent: 10 },
];

/** Firestore allows 500 writes per batch; stay well under it. */
export const MAX_BATCH_WRITES = 400;
/** Most drafts one batch edit / discard request will touch. */
export const MAX_BATCH_DRAFTS = 1000;

export const MAX_PRICE = 1_000_000;

export interface BatchPatch {
  price?: number;
  condition?: string;
  /** Bronze / Silver / Gold bundle deal, or null to sell singly. */
  multiCardTier?: BatchTier | null;
  /** Percent-off multi-buy discount (buy 2 save 5%, buy 5 save 10%). */
  multibuyEnabled?: boolean;
  /** "Make offer" on the listing page. */
  isNegotiable?: boolean;
  /** Reverse bidding: buyers place bids instead of buying outright. */
  isReverseBidding?: boolean;
  /** Time-based price-drop (Dutch) auction and its settings. */
  isDutchAuction?: boolean;
  dutchAuctionDropAmount?: number;
  dutchAuctionIntervalHours?: number;
  dutchAuctionFloorPrice?: number;
  /** Buy & Collect (local cash pickup). */
  allowLocalPickup?: boolean;
  brand?: string;
}

const money = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
};

const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

/**
 * Validate a patch from the browser. Unknown keys are dropped, bad values throw with a
 * plain-words message. Throws if nothing would change.
 */
export function validateBatchPatch(raw: unknown, allowedConditions?: readonly string[]): BatchPatch {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Nothing to change.');
  const r = raw as Record<string, unknown>;
  const out: BatchPatch = {};

  if (r.price !== undefined) {
    const p = money(r.price);
    if (p === null || p <= 0 || p > MAX_PRICE) throw new Error('Price must be more than $0.');
    out.price = p;
  }
  if (r.condition !== undefined) {
    const c = typeof r.condition === 'string' ? r.condition.trim() : '';
    if (!c || c.length > 40) throw new Error('Pick a condition.');
    if (allowedConditions && !allowedConditions.includes(c)) throw new Error('Pick a condition from the list.');
    out.condition = c;
  }
  if (r.multiCardTier !== undefined) {
    if (r.multiCardTier === null || r.multiCardTier === 'none' || r.multiCardTier === '') out.multiCardTier = null;
    else if ((BATCH_TIERS as readonly string[]).includes(String(r.multiCardTier))) out.multiCardTier = r.multiCardTier as BatchTier;
    else throw new Error('Deal tier must be Bronze, Silver, Gold or none.');
  }
  for (const k of ['multibuyEnabled', 'isNegotiable', 'isReverseBidding', 'isDutchAuction', 'allowLocalPickup'] as const) {
    if (r[k] === undefined) continue;
    const b = bool(r[k]);
    if (b === undefined) throw new Error(`Invalid value for ${k}.`);
    out[k] = b;
  }
  if (out.isDutchAuction) {
    const drop = money(r.dutchAuctionDropAmount);
    const hours = money(r.dutchAuctionIntervalHours);
    const floorRaw = r.dutchAuctionFloorPrice;
    const floor = floorRaw === undefined || floorRaw === null || floorRaw === '' ? 0 : money(floorRaw);
    if (drop === null || drop <= 0) throw new Error('Price-drop auction: set a drop amount above $0.');
    if (hours === null || hours < 1 || hours > 24 * 30) throw new Error('Price-drop auction: the drop interval must be 1 hour or more.');
    if (floor === null || floor < 0) throw new Error('Price-drop auction: the floor price can\'t be negative.');
    out.dutchAuctionDropAmount = drop;
    out.dutchAuctionIntervalHours = Math.round(hours);
    out.dutchAuctionFloorPrice = floor;
  }
  if (out.isReverseBidding && out.isDutchAuction) throw new Error('Pick either reverse bidding or a price-drop auction, not both.');
  if (r.brand !== undefined) {
    const b = typeof r.brand === 'string' ? r.brand.trim().replace(/\s+/g, ' ') : '';
    if (!b || b.length > 60) throw new Error('Brand must be 1 to 60 characters.');
    out.brand = b;
  }
  if (!Object.keys(out).length) throw new Error('Nothing to change.');
  return out;
}

/** Plain-words lines for the "this will change N listings" confirmation. */
export function describeBatchPatch(p: BatchPatch, tierLabel: (t: BatchTier) => string = defaultTierLabel): string[] {
  const lines: string[] = [];
  const onOff = (b: boolean) => (b ? 'on' : 'off');
  if (p.price !== undefined) lines.push(`Price → $${p.price.toFixed(2)}`);
  if (p.condition !== undefined) lines.push(`Condition → ${p.condition}`);
  if (p.multiCardTier !== undefined) lines.push(`Deal tier → ${p.multiCardTier ? tierLabel(p.multiCardTier) : 'None (sell singly)'}`);
  if (p.multibuyEnabled !== undefined) lines.push(`Multi-buy discount → ${p.multibuyEnabled ? 'on (keeps existing steps, or buy 2 save 5% / buy 5 save 10%)' : 'off'}`);
  if (p.isNegotiable !== undefined) lines.push(`Make offer → ${onOff(p.isNegotiable)}`);
  if (p.isReverseBidding !== undefined) lines.push(`Reverse bidding → ${onOff(p.isReverseBidding)}`);
  if (p.isDutchAuction !== undefined) {
    lines.push(p.isDutchAuction
      ? `Price-drop auction → on (drops $${p.dutchAuctionDropAmount?.toFixed(2)} every ${p.dutchAuctionIntervalHours}h, floor $${(p.dutchAuctionFloorPrice ?? 0).toFixed(2)})`
      : 'Price-drop auction → off');
  }
  if (p.allowLocalPickup !== undefined) lines.push(`Local pickup (Buy & Collect) → ${onOff(p.allowLocalPickup)}`);
  if (p.brand !== undefined) lines.push(`Brand → ${p.brand}`);
  return lines;
}

function defaultTierLabel(t: BatchTier) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const isTier = (v: unknown): v is BatchTier => typeof v === 'string' && (BATCH_TIERS as readonly string[]).includes(v);

/**
 * Field updates to write for one existing draft. Throws (per draft) when the result
 * wouldn't make sense for that listing, e.g. a floor price at or above its price.
 * `isTierCategory` says whether Bronze/Silver/Gold apply to the listing's category.
 */
export function buildDraftUpdate(p: BatchPatch, existing: Record<string, any>, isTierCategory: boolean): Record<string, any> {
  const u: Record<string, any> = {};
  if (p.price !== undefined) u.price = p.price;
  if (p.condition !== undefined) u.condition = p.condition;
  if (p.brand !== undefined) { u.brand = p.brand; u.manufacturer = p.brand; }
  if (p.isNegotiable !== undefined) u.isNegotiable = p.isNegotiable;
  if (p.allowLocalPickup !== undefined) u.allowLocalPickup = p.allowLocalPickup;

  if (p.isReverseBidding !== undefined) {
    u.isReverseBidding = p.isReverseBidding;
    if (p.isReverseBidding && existing.isDutchAuction) u.isDutchAuction = false;
  }
  if (p.isDutchAuction !== undefined) {
    u.isDutchAuction = p.isDutchAuction;
    if (p.isDutchAuction) {
      const price = Number(p.price ?? existing.price) || 0;
      if (!(price > 0)) throw new Error('Set a price before turning on a price-drop auction.');
      if ((p.dutchAuctionFloorPrice ?? 0) >= price) throw new Error(`Floor price must be below the listing price ($${price.toFixed(2)}).`);
      u.dutchAuctionDropAmount = p.dutchAuctionDropAmount;
      u.dutchAuctionIntervalHours = p.dutchAuctionIntervalHours;
      u.dutchAuctionFloorPrice = p.dutchAuctionFloorPrice ?? 0;
      if (existing.isReverseBidding && p.isReverseBidding === undefined) u.isReverseBidding = false;
    }
  } else if (p.price !== undefined && existing.isDutchAuction && Number(existing.dutchAuctionFloorPrice) >= p.price) {
    throw new Error(`New price must stay above this listing's price-drop floor ($${Number(existing.dutchAuctionFloorPrice).toFixed(2)}).`);
  }

  if (p.multiCardTier !== undefined) {
    if (p.multiCardTier && !isTierCategory) throw new Error('Bronze/Silver/Gold deals only apply to cards and coins.');
    u.multiCardTier = p.multiCardTier;
  }
  const tier = p.multiCardTier !== undefined ? p.multiCardTier : existing.multiCardTier;
  const tierOn = isTierCategory && isTier(tier);
  const existingSteps = Array.isArray(existing.multibuyTiers) ? existing.multibuyTiers : [];
  if (p.multibuyEnabled !== undefined) {
    if (p.multibuyEnabled) {
      u.multibuyEnabled = true;
      if (!existingSteps.length) u.multibuyTiers = DEFAULT_MULTIBUY_STEPS.map((s) => ({ ...s }));
    } else {
      u.multibuyTiers = [];
      // A Bronze/Silver/Gold listing always shows on /multibuy (same rule as saving a draft).
      u.multibuyEnabled = tierOn;
    }
  } else if (p.multiCardTier !== undefined) {
    u.multibuyEnabled = tierOn || (!!existing.multibuyEnabled && existingSteps.length > 0);
  }
  return u;
}

/** Why a draft can't be published yet, or null if it looks ready. Mirrors publishListingAs. */
export function publishBlocker(row: { title?: string; price?: number; imageCount?: number; isReverseBidding?: boolean; dirty?: boolean; error?: string | null }): string | null {
  if (!String(row.title || '').trim()) return 'No title';
  if (!row.imageCount) return 'No photos';
  if (!row.isReverseBidding && !(Number(row.price) > 0)) return 'No price';
  return null;
}

export interface SkippedDraft { id: string; title: string; reason: string }

/** Split rows into ones to publish and ones to skip (with the reason). */
export function splitPublishable<T extends { id: string; title?: string; price?: number; imageCount?: number; isReverseBidding?: boolean }>(rows: T[]): { ready: T[]; skipped: SkippedDraft[] } {
  const ready: T[] = [];
  const skipped: SkippedDraft[] = [];
  for (const r of rows) {
    const reason = publishBlocker(r);
    if (reason) skipped.push({ id: r.id, title: String(r.title || '').trim() || 'Untitled draft', reason });
    else ready.push(r);
  }
  return { ready, skipped };
}

/** Local copy of a row with the patch applied (for the grid after a successful save). */
export function applyPatchToRow<T extends Record<string, any>>(row: T, p: BatchPatch): T {
  const next: Record<string, any> = { ...row };
  for (const [k, v] of Object.entries(p)) if (v !== undefined) next[k] = v;
  if (p.isReverseBidding) next.isDutchAuction = false;
  if (p.isDutchAuction) next.isReverseBidding = false;
  return next as T;
}

export function chunk<T>(arr: T[], size: number): T[][] {
  if (size < 1) throw new Error('chunk size must be >= 1');
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export function uniqueIds(ids: unknown, max = MAX_BATCH_DRAFTS): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 128 && !x.includes('/')))].slice(0, max);
}
