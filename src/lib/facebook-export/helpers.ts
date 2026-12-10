/**
 * Facebook Marketplace export helpers: title, description, price text,
 * watermark geometry, file names and a tiny store-only ZIP writer.
 * Pure and client-safe so they can be unit tested without a browser.
 */
import { getProductUrl } from '@/lib/utils/url';
import { isCoinListing } from '@/lib/coin-listings';
import { coinSpecRows } from '@/lib/coins/display';
import { tcgSpecRows } from '@/lib/pokemon/display';
import { isTcgListing } from '@/lib/tcg-listings';
import { isCardCategory } from '@/lib/constants/marketplace';

export const SITE_ORIGIN = 'https://benched.au';
/** Facebook Marketplace titles are capped at about 100 characters. */
export const FB_TITLE_MAX = 100;
/** Facebook Marketplace takes up to 10 photos per listing. */
export const FB_MAX_PHOTOS = 10;
/** Longest edge of an exported photo, so phones don't run out of memory. */
export const EXPORT_MAX_EDGE = 2400;
const DESCRIPTION_MAX = 4500;

export const FB_MARKETPLACE_URL = 'https://www.facebook.com/marketplace/create/item';

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

export type ExportListing = {
  id: string;
  title?: string;
  description?: string;
  price?: number | string;
  category?: string;
  subCategory?: unknown;
  storefrontId?: unknown;
  condition?: string;
  brand?: string;
  model?: string;
  size?: string;
  colorway?: string;
  styleCode?: string;
  year?: number | string;
  manufacturer?: string;
  player?: string;
  cardNumber?: string;
  gradingCompany?: string;
  grade?: string;
  setName?: string;
  set?: string;
  imageUrls?: string[];
  [key: string]: any;
};

/** Cut a title to max characters at a word boundary, without a dangling separator. */
export function truncateTitle(title: string, max: number = FB_TITLE_MAX): string {
  const t = clean(title);
  if (t.length <= max) return t;
  const hard = t.slice(0, max);
  const lastSpace = hard.lastIndexOf(' ');
  // Only back up to a word boundary if it doesn't throw away most of the title.
  const cut = lastSpace >= Math.floor(max * 0.6) ? hard.slice(0, lastSpace) : hard;
  return cut.replace(/[\s,;:|/&+-]+$/g, '').trim();
}

/** Marketplace title: the listing title plus the year/brand/size when it doesn't already say so. */
export function buildFacebookTitle(p: ExportListing, max: number = FB_TITLE_MAX): string {
  let title = clean(p.title) || 'Item for sale';
  const lower = () => title.toLowerCase();
  if (isCardCategory(p.category) || isTcgListing(p as any)) {
    const year = clean(p.year);
    const maker = clean(p.manufacturer);
    if (maker && !lower().includes(maker.toLowerCase())) title = maker + ' ' + title;
    if (year && !title.includes(year)) title = year + ' ' + title;
  } else if (!isCoinListing(p as any)) {
    const brand = clean(p.brand);
    if (brand && !lower().includes(brand.toLowerCase())) title = brand + ' ' + title;
    const size = clean(p.size);
    if (size && !/\b(size|us\s*\d|uk\s*\d|eu\s*\d)\b/i.test(title)) {
      title += /^(us|uk|eu)/i.test(size) ? ' ' + size : ' Size US ' + size;
    }
  }
  return truncateTitle(title, max);
}

/** Price text for display ($120 or $120.50) and for pasting into the Marketplace price box (120 or 120.50). */
export function formatFacebookPrice(price: unknown): { display: string; copy: string } | null {
  const n = typeof price === 'number' ? price : Number(price);
  if (!Number.isFinite(n) || n <= 0) return null;
  const copy = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return { display: '$' + copy, copy };
}

export function listingAbsoluteUrl(p: ExportListing): string {
  return SITE_ORIGIN + getProductUrl({
    id: p.id,
    title: p.title || 'item',
    category: p.category,
    subCategory: p.subCategory,
    storefrontId: p.storefrontId,
    brand: p.brand,
    size: p.size,
  });
}

export type DetailRow = { label: string; value: string };

/** Facts the listing really has, for the description. Never invents anything. */
export function listingDetailRows(p: ExportListing): DetailRow[] {
  const rows: DetailRow[] = [];
  const seen = new Set<string>();
  const add = (label: string, value: unknown) => {
    const v = clean(value);
    const key = label.toLowerCase();
    if (!v || seen.has(key)) return;
    seen.add(key);
    rows.push({ label, value: v });
  };
  if (isCoinListing(p as any)) {
    for (const r of coinSpecRows(p as any)) add(r.label, r.value);
    return rows;
  }
  for (const r of tcgSpecRows(p)) add(r.label, r.value);
  add('Condition', p.condition);
  add('Player', p.player);
  add('Year', p.year);
  add('Brand', p.brand);
  add('Manufacturer', p.manufacturer);
  add('Set', p.setName || p.set);
  add('Model', p.model);
  add('Card number', p.cardNumber);
  add('Size', p.size);
  add('Colourway', p.colorway);
  add('Style code', p.styleCode);
  const company = clean(p.gradingCompany);
  if (company && company.toLowerCase() !== 'raw') add('Grade', clean(company + ' ' + clean(p.grade)));
  return rows;
}

/** Marketplace description from the listing's real fields, ending with the absolute listing URL. */
export function buildFacebookDescription(p: ExportListing): string {
  const lines: string[] = [];
  const price = formatFacebookPrice(p.price);
  if (price) lines.push('Price: ' + price.display);
  for (const r of listingDetailRows(p)) lines.push(r.label + ': ' + r.value);
  const blocks: string[] = [lines.join('\n')];

  const body = String(p.description ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (body) blocks.push(body);
  blocks.push('Payment: PayID or cash.');

  const url = listingAbsoluteUrl(p);
  const footer = 'View this listing on Benched: ' + url;
  let text = blocks.filter(Boolean).join('\n\n');
  const room = DESCRIPTION_MAX - footer.length - 2;
  if (text.length > room) text = text.slice(0, Math.max(0, room - 1)).replace(/\s+\S*$/, '').trimEnd() + '…';
  return text + '\n\n' + footer;
}

export function buildCopyAll(title: string, priceCopy: string | null, description: string): string {
  return [title, priceCopy ? 'Price: $' + priceCopy : '', description].filter(Boolean).join('\n\n');
}

export function facebookShareUrl(listingUrl: string): string {
  return 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(listingUrl);
}

/** Scale (w, h) down so the longest edge is at most maxEdge. Never scales up. */
export function fitWithin(w: number, h: number, maxEdge: number = EXPORT_MAX_EDGE): { width: number; height: number } {
  const longest = Math.max(w, h);
  if (!(longest > maxEdge)) return { width: Math.round(w), height: Math.round(h) };
  const k = maxEdge / longest;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Where the small benched.au logo goes: top-right corner, about 14% of the photo width
 * (never below 72px or above 30% of the width), with padding and a rounded backing behind it.
 */
export function watermarkLayout(
  imgW: number,
  imgH: number,
  logoW: number,
  logoH: number,
  opts: { widthFraction?: number } = {},
): { logo: Rect; backing: Rect; radius: number } {
  const fraction = opts.widthFraction ?? 0.14;
  const aspect = logoW > 0 && logoH > 0 ? logoH / logoW : 0.4;
  const w = Math.round(Math.min(imgW * 0.3, Math.max(72, imgW * fraction)));
  const h = Math.round(w * aspect);
  const margin = Math.max(8, Math.round(imgW * 0.025)); // gap from the photo edge
  const inner = Math.max(4, Math.round(w * 0.08)); // padding inside the backing
  const backing: Rect = {
    x: imgW - margin - w - inner * 2,
    y: margin,
    w: w + inner * 2,
    h: h + inner * 2,
  };
  const logo: Rect = { x: backing.x + inner, y: backing.y + inner, w, h };
  return { logo, backing, radius: Math.round(inner * 1.2) };
}

/** True when the backing sits fully inside an image of this size. */
export function layoutFits(imgW: number, imgH: number, layout: { backing: Rect }): boolean {
  const b = layout.backing;
  return b.x >= 0 && b.y >= 0 && b.x + b.w <= imgW && b.y + b.h <= imgH;
}

/** "benched-<listing-slug>-01.jpg" style names, in photo order. */
export function exportFileName(title: string, index: number, total: number): string {
  const slug = clean(title)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '') || 'listing';
  const digits = Math.max(2, String(total).length);
  return 'benched-' + slug + '-' + String(index + 1).padStart(digits, '0') + '.jpg';
}

/**
 * Only images in this project's own storage bucket may be fetched through the image proxy,
 * so it can't be used to fetch arbitrary URLs.
 */
export const ALLOWED_STORAGE_BUCKETS = ['studio-3973035687-658c0.firebasestorage.app', 'studio-3973035687-658c0.appspot.com'];

export function isAllowedStorageImageUrl(raw: string, buckets: readonly string[] = ALLOWED_STORAGE_BUCKETS): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  if (u.hostname === 'firebasestorage.googleapis.com') {
    const m = /^\/v0\/b\/([^/]+)\/o\/[^/]+$/.exec(u.pathname);
    return !!m && buckets.includes(m[1]);
  }
  if (u.hostname === 'storage.googleapis.com') {
    const m = /^\/([^/]+)\/.+/.exec(u.pathname);
    return !!m && buckets.includes(m[1]);
  }
  return false;
}

// ---- Minimal ZIP (store only: JPEGs are already compressed) ----

let crcTable: Uint32Array | null = null;
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZip(files: { name: string; data: Uint8Array }[], now: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate = ((Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    parts.push(local, f.data);

    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);
    offset += local.length + f.data.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let pos = 0;
  for (const a of all) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}
