/** Watched-listing price-drop planning (pure, unit tested). Docs live in listing_watches/{uid}_{productId}. */

export const MAX_WATCHES_PER_USER = 100;
/** A drop must be at least this many dollars (avoids alerts for 1-cent tweaks). */
export const MIN_DROP_DOLLARS = 0.5;

export interface ListingWatch {
  id: string;
  userId: string;
  productId: string;
  /** Price the buyer last saw: when they started watching, or the price in the last alert. */
  lastPrice: number;
  /** Optional "tell me when it's $X or less". */
  targetPrice?: number | null;
  alertsEnabled?: boolean;
}

export interface WatchedProduct {
  id: string;
  price?: number;
  status?: string;
  isDraft?: boolean;
  sellerId?: string;
  title?: string;
}

export interface PriceDropAlert {
  watchId: string;
  userId: string;
  productId: string;
  fromPrice: number;
  toPrice: number;
  hitTarget: boolean;
}

export const watchDocId = (uid: string, productId: string) => `${uid}_${productId}`.replace(/[^\w-]/g, '').slice(0, 300);

const money = (n: unknown) => Math.round(Number(n) * 100) / 100;

export function sanitizeTargetPrice(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = money(v);
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? n : null;
}

/**
 * For each watch whose listing is live and now cheaper than the price the buyer last saw:
 * - with a target price, alert only once the price is at or below the target;
 * - without one, alert on any drop of at least MIN_DROP_DOLLARS.
 * `priceUpdates` holds the new lastPrice for every watch whose price moved (up or down, alerted or not),
 * so a later drop is measured from the current price and nobody is alerted twice for one drop.
 */
export function planPriceDropAlerts(watches: ListingWatch[], products: Map<string, WatchedProduct> | WatchedProduct[]) {
  const byId = products instanceof Map ? products : new Map(products.map((p) => [p.id, p]));
  const alerts: PriceDropAlert[] = [];
  const priceUpdates: { watchId: string; lastPrice: number }[] = [];
  for (const w of watches) {
    const p = byId.get(w.productId);
    if (!p || !w.userId) continue;
    const now = money(p.price);
    if (!Number.isFinite(now) || now <= 0) continue;
    const last = money(w.lastPrice);
    const live = p.status === 'available' && p.isDraft !== true;
    if (!live) continue;
    if (!Number.isFinite(last) || last <= 0) { priceUpdates.push({ watchId: w.id, lastPrice: now }); continue; }
    if (now === last) continue;
    const target = sanitizeTargetPrice(w.targetPrice);
    const dropped = last - now >= MIN_DROP_DOLLARS;
    const ok = w.alertsEnabled !== false && p.sellerId !== w.userId && dropped && (target === null || now <= target);
    if (ok) alerts.push({ watchId: w.id, userId: w.userId, productId: w.productId, fromPrice: last, toPrice: now, hitTarget: target !== null });
    // Only move lastPrice down when we alerted, or up when the price rose; a small un-alerted
    // drop keeps the old baseline so several small cuts still add up to an alert. Paused watches
    // just follow the price, so turning alerts back on doesn't fire for an old drop.
    if (ok || now > last || w.alertsEnabled === false) priceUpdates.push({ watchId: w.id, lastPrice: now });
  }
  return { alerts, priceUpdates };
}

export function priceDropText(a: PriceDropAlert, title: string) {
  const t = String(title || 'A listing you watch').replace(/\s+/g, ' ').trim().slice(0, 70);
  const fmt = (n: number) => `$${n.toFixed(2)}`;
  return {
    title: a.hitTarget ? `Target price hit: ${t}` : `Price drop: ${t}`,
    message: `Now ${fmt(a.toPrice)} (was ${fmt(a.fromPrice)}).`,
  };
}
