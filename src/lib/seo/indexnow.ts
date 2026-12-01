/**
 * Ping participating search engines (Bing, Yandex, Seznam and others) via the
 * IndexNow API when a public listing URL changes.
 *
 * The key is public by design: it is also served as https://benched.au/<key>.txt.
 * Do not add it to apphosting.yaml. Never block a seller or buyer action on this ping.
 */
import { getProductUrl } from '@/lib/utils/url';

export const INDEXNOW_HOST = 'benched.au';
/** Public IndexNow key (also the key-file name under /public). */
export const INDEXNOW_KEY = '8a03d8da1efc47ca3eb9cb6341f3799e516ad9d72b94eb860cb711b3d531732f';
export const INDEXNOW_KEY_PATH = `/${INDEXNOW_KEY}.txt`;
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_BATCH_SIZE = 100;
export const INDEXNOW_TIMEOUT_MS = 4000;
const FLUSH_DELAY_MS = 250;

const SITE_ORIGIN = `https://${INDEXNOW_HOST}`;

type IndexNowResult = { ok: boolean; status: number };

let enabledOverride: boolean | undefined;
let queued: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function indexNowKeyLocation(): string {
  return `${SITE_ORIGIN}${INDEXNOW_KEY_PATH}`;
}

/**
 * Production-only. Skipped in development, Vitest, Playwright/e2e builds and
 * when the Firebase emulators are in use, so local and CI work never pings Bing.
 */
export function shouldNotifyIndexNow(): boolean {
  if (enabledOverride !== undefined) return enabledOverride;
  if (process.env.NODE_ENV !== 'production') return false;
  if (process.env.NEXT_PUBLIC_USE_EMULATORS === 'true') return false;
  if (process.env.NEXT_PUBLIC_E2E_EMULATORS === 'true') return false;
  if (process.env.E2E === '1' || process.env.E2E === 'true') return false;
  if (process.env.PLAYWRIGHT === '1' || process.env.PLAYWRIGHT === 'true') return false;
  return true;
}

/** Test-only hook. Pass undefined to restore the env guard. */
export function setIndexNowEnabledForTests(value: boolean | undefined): void {
  enabledOverride = value;
}

export function resetIndexNowQueueForTests(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  queued = [];
}

function toAbsoluteUrl(url: string): string | null {
  const raw = String(url || '').trim();
  if (!raw) return null;
  try {
    const parsed = raw.startsWith('http://') || raw.startsWith('https://')
      ? new URL(raw)
      : new URL(raw.startsWith('/') ? raw : `/${raw}`, SITE_ORIGIN);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.hostname !== INDEXNOW_HOST && parsed.hostname !== `www.${INDEXNOW_HOST}`) return null;
    parsed.hash = '';
    parsed.hostname = INDEXNOW_HOST;
    parsed.protocol = 'https:';
    return parsed.toString().replace(/\/$/, '') === `https://${INDEXNOW_HOST}`
      ? `https://${INDEXNOW_HOST}/`
      : parsed.toString();
  } catch {
    return null;
  }
}

export function uniqueIndexNowUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    const abs = toAbsoluteUrl(url);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    out.push(abs);
  }
  return out;
}

export type IndexNowListing = {
  id?: string;
  title?: string;
  category?: string;
  subCategory?: unknown;
  storefrontId?: unknown;
  brand?: string;
  size?: string;
};

export function listingIndexNowUrl(product: IndexNowListing | null | undefined): string | null {
  if (!product?.id) return null;
  return `${SITE_ORIGIN}${getProductUrl({
    id: String(product.id),
    title: String(product.title || 'item'),
    category: product.category,
    subCategory: product.subCategory,
    storefrontId: product.storefrontId,
    brand: product.brand,
    size: product.size,
  })}`;
}

export function wtbIndexNowUrl(id: string | null | undefined): string | null {
  const trimmed = String(id || '').trim();
  if (!trimmed) return null;
  return `${SITE_ORIGIN}/wtb/${encodeURIComponent(trimmed)}`;
}

/**
 * POST a batch of URLs to IndexNow. Used by the one-off sitemap script and tests.
 * Returns the HTTP status (0 when the request could not be sent).
 */
export async function notifyIndexNow(
  urls: string[],
  opts?: { timeoutMs?: number },
): Promise<IndexNowResult> {
  const urlList = uniqueIndexNowUrls(urls).slice(0, INDEXNOW_BATCH_SIZE);
  if (!urlList.length || !INDEXNOW_KEY) return { ok: false, status: 0 };

  const timeoutMs = opts?.timeoutMs ?? INDEXNOW_TIMEOUT_MS;
  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: INDEXNOW_HOST,
        key: INDEXNOW_KEY,
        keyLocation: indexNowKeyLocation(),
        urlList,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    console.warn('IndexNow ping failed (non-blocking):', err);
    return { ok: false, status: 0 };
  }
}

async function flushQueuedUrls(): Promise<void> {
  const batch = uniqueIndexNowUrls(queued.splice(0, queued.length));
  for (let i = 0; i < batch.length; i += INDEXNOW_BATCH_SIZE) {
    await notifyIndexNow(batch.slice(i, i + INDEXNOW_BATCH_SIZE));
  }
}

/** Flush any pending fire-and-forget batch. Tests use this with fake timers. */
export async function flushIndexNowQueue(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  await flushQueuedUrls();
}

/**
 * Queue URLs and POST them in the background. Never throws to the caller, never
 * waits for the network, and no-ops outside production.
 */
export function scheduleIndexNow(urls: string[]): void {
  try {
    if (!shouldNotifyIndexNow()) return;
    const next = uniqueIndexNowUrls(urls);
    if (!next.length) return;
    queued.push(...next);
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushQueuedUrls().catch((err) => {
        console.warn('IndexNow flush failed (non-blocking):', err);
      });
    }, FLUSH_DELAY_MS);
  } catch (err) {
    console.warn('IndexNow schedule failed (non-blocking):', err);
  }
}

/** Fire-and-forget IndexNow ping for one or more listing records. */
export function scheduleListingIndexNow(
  ...products: Array<IndexNowListing | null | undefined>
): void {
  scheduleIndexNow(products.map(listingIndexNowUrl).filter((u): u is string => Boolean(u)));
}

/** Fire-and-forget IndexNow ping for a Want To Buy post. */
export function scheduleWtbIndexNow(id: string | null | undefined): void {
  const url = wtbIndexNowUrl(id);
  if (url) scheduleIndexNow([url]);
}
