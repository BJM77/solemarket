import type { Product } from '@/lib/types';
import { isSneakerCategory } from '@/lib/constants/marketplace';
import { listingSeoState } from './listing-status';
import { isPlaceholderSellerName } from '@/lib/utils/seller-name';
import { fitMetaDescription, META_DESCRIPTION_MAX } from './page-descriptions';

/** Target <title> length before the site-wide " | Benched" suffix. */
export const LISTING_TITLE_MAX = 65;

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokens = (v: string) => fold(v).split(/[^a-z0-9]+/).filter(Boolean);

/** True when every word of `extra` already appears in `title`. */
function alreadyIn(title: string, extra: string): boolean {
  const have = new Set(tokens(title));
  const want = tokens(extra);
  return want.length > 0 && want.every((t) => have.has(t));
}

/** Cut on a word boundary and add an ellipsis. */
function trimWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** Format a US shoe size cleanly (e.g. "US 11") without doubling up "US" or "Size". */
function formatShoeSizeLabel(size: unknown): string | null {
  const raw = clean(size);
  if (!raw) return null;
  if (/^size\b/i.test(raw)) return raw;
  if (/^(us|uk|eu)\b/i.test(raw)) return `Size ${raw}`;
  return `Size US ${raw}`;
}

/**
 * Search title for a listing page: the seller's title plus only the details it
 * doesn't already say (for cards: year, card number, slab grade; for sneakers:
 * brand, colorway, size, and price in AUD). The root layout appends " | Benched".
 */
export function listingSeoTitle(product: Pick<Product, 'title'> & Partial<Product>): string {
  let title = clean(product.title) || 'Listing';
  const isShoe = isSneakerCategory(product.category);

  if (isShoe) {
    // Prefix brand if the seller omitted it (e.g. "Kobe 6 Protro Reverse Grinch" -> "Nike Kobe 6 Protro Reverse Grinch")
    const brand = clean(product.brand);
    if (brand && !alreadyIn(title, brand)) {
      title = `${brand} ${title}`;
    }
    const colorway = clean(product.colorway || product.color);
    if (colorway && title.length < 36 && !alreadyIn(title, colorway)) {
      title = `${title} ${colorway}`;
    }
    const sizeLabel = formatShoeSizeLabel(product.size);
    const hasSizeInTitle = /\b(size|us\s*\d|uk\s*\d|eu\s*\d)\b/i.test(title);
    const titleWithSize = sizeLabel && !hasSizeInTitle ? `${title} (${sizeLabel})` : title;

    const priceNum = Number(product.price);
    const priceSuffix = Number.isFinite(priceNum) && priceNum > 0
      ? `$${Number.isInteger(priceNum) ? priceNum : priceNum.toFixed(2)} AUD`
      : '';

    const year = clean(product.year);
    const yearExtra = !priceSuffix && !sizeLabel && year && !alreadyIn(titleWithSize, year) ? year : '';
    const extra = priceSuffix || yearExtra;

    if (!extra) return trimWords(titleWithSize, LISTING_TITLE_MAX);
    const full = `${titleWithSize} – ${extra}`;
    if (full.length <= LISTING_TITLE_MAX) return full;
    const room = LISTING_TITLE_MAX - extra.length - 3;
    return room >= 25 ? `${trimWords(titleWithSize, room)} – ${extra}` : trimWords(titleWithSize, LISTING_TITLE_MAX);
  }

  const extras: string[] = [];
  const year = clean(product.year);
  if (year && !alreadyIn(title, year)) extras.push(year);
  const set = clean((product as any).set);
  // Short, generic titles ("Chet Holmgren", "Trading Card") benefit from the set/brand.
  // The product line ("Panini NBA Hoops", "Panini Mosaic - Introductions") tells two
  // same-player listings apart better than the bare maker ("Panini"), so prefer it.
  const brandOrMaker = clean(product.brand || product.manufacturer);
  const model = clean(product.model).replace(/\s+-\s+/g, ' ');
  const modelAddsDetail = Boolean(model) && !alreadyIn(brandOrMaker, model);
  const setLike = set || (modelAddsDetail ? model : '') || brandOrMaker;
  if (setLike && title.length < 30 && !alreadyIn(title, setLike)) extras.push(setLike);
  const num = clean(product.cardNumber).replace(/^#/, '');
  if (num && !alreadyIn(title, num)) extras.push(`#${num}`);
  const graded = product.gradingCompany && product.gradingCompany !== 'Raw';
  if (graded) {
    const grade = clean(`${product.gradingCompany} ${product.grade || ''}`);
    if (!alreadyIn(title, grade)) extras.push(grade);
  }
  // Nothing else to say about a short raw-card title: the condition at least adds a detail.
  const condition = clean(product.condition);
  if (!extras.length && !graded && condition && title.length < 30 && !alreadyIn(title, condition)) extras.push(condition);
  const extra = extras.join(' ');
  if (!extra) return trimWords(title, LISTING_TITLE_MAX);
  const full = `${title} – ${extra}`;
  if (full.length <= LISTING_TITLE_MAX) return full;
  // Keep the extras when the title can give up a little room; otherwise the title wins.
  const room = LISTING_TITLE_MAX - extra.length - 3;
  return room >= 25 ? `${trimWords(title, room)} – ${extra}` : trimWords(title, LISTING_TITLE_MAX);
}

/**
 * Share title (og:title / twitter:title) for a listing: the full product name,
 * never cut short. Search <title> stays the shorter listingSeoTitle.
 */
export function listingShareTitle(product: Pick<Product, 'title'> & Partial<Product>): string {
  return clean(product.title) || listingSeoTitle(product);
}

/**
 * Meta description for a listing page: combines condition, size/grade, seller location
 * (or Perth pickup / Australia-wide shipping), price, and payment method.
 */
export function listingSeoDescription(
  product: Pick<Product, 'title'> & Partial<Product>,
  sellerInfo?: Record<string, any> | null,
): string {
  const custom = clean(product.seoDescription);
  if (custom.length >= 60) return fitMetaDescription(custom);

  const isShoe = isSneakerCategory(product.category);
  const loc = clean(
    (product as any).location ||
    (product as any).sellerLocation ||
    sellerInfo?.location ||
    (product.allowLocalPickup ? 'Perth, WA' : ''),
  );
  const delivery = loc
    ? `${loc} pickup or Aus-wide shipping`
    : 'Ships Australia-wide or Perth pickup';

  const priceNum = Number(product.price);
  const priceText = Number.isFinite(priceNum) && priceNum > 0
    ? ` – $${Number.isInteger(priceNum) ? priceNum : priceNum.toFixed(2)} AUD`
    : '';

  const availability = listingSeoState(product.status, product.quantity).availability;
  const priceBare = priceText.replace(/^\s+[–-]\s+/, '');

  const closeLive = ` on Benched (${delivery}). Pay the seller by PayID or cash, in Perth or Australia-wide.`;
  // Shorter endings for long titles, so the description ends on a full sentence instead of "…".
  const closeLiveShort = ` on Benched (${delivery}). Pay the seller by PayID or cash.`;
  const closeLiveShortest = ` on Benched. Pay the seller by PayID or cash.`;
  const closeSold = ` was listed${priceBare ? ` at ${priceBare}` : ''} on Benched (${delivery}). This listing has sold.`;
  const closeOos = `${priceText} on Benched (${delivery}). This listing is currently out of stock.`;

  const sentence = (titleAndSpecs: string) => {
    if (availability === 'https://schema.org/SoldOut') return `${titleAndSpecs}${closeSold}`;
    if (availability === 'https://schema.org/OutOfStock' || availability === 'https://schema.org/Discontinued') {
      return `${titleAndSpecs}${closeOos}`;
    }
    for (const close of [closeLive, closeLiveShort]) {
      const s = `Buy ${titleAndSpecs}${priceText}${close}`;
      if (s.length <= META_DESCRIPTION_MAX) return s;
    }
    return `Buy ${titleAndSpecs}${priceText}${closeLiveShortest}`;
  };

  if (isShoe) {
    const specs = [
      product.size ? formatShoeSizeLabel(product.size) : null,
      product.condition ? clean(product.condition) : null,
      product.styleCode ? clean(product.styleCode) : null,
    ].filter(Boolean);
    const specStr = specs.length ? ` (${specs.join(', ')})` : '';
    return fitMetaDescription(sentence(`${clean(product.title)}${specStr}`));
  }

  const cardSpecs = [
    product.year ? String(product.year) : null,
    product.brand || product.manufacturer || null,
    (product as any).set || null,
    product.cardNumber ? `#${String(product.cardNumber).replace(/^#/, '')}` : null,
    product.gradingCompany && product.gradingCompany !== 'Raw'
      ? `${product.gradingCompany} ${product.grade || ''}`.trim()
      : product.condition || null,
  ].filter(Boolean);
  const specStr = cardSpecs.length ? ` (${cardSpecs.join(', ')})` : '';
  return fitMetaDescription(sentence(`${clean(product.title)}${specStr}`));
}

/** Manufacturers we can name confidently from a set/brand field. Longest first. */
const MAKERS: Array<[RegExp, string]> = [
  [/^upper deck\b/i, 'Upper Deck'],
  [/^o[- ]pee[- ]chee\b/i, 'O-Pee-Chee'],
  [/^wizards of the coast\b/i, 'Wizards of the Coast'],
  [/^(the )?pok[eé]mon( company)?\b/i, 'Pokémon'],
  [/^panini\b/i, 'Panini'],
  [/^topps\b/i, 'Topps'],
  [/^bowman\b/i, 'Bowman'],
  [/^fleer\b/i, 'Fleer'],
  [/^leaf\b/i, 'Leaf'],
  [/^sky ?box\b/i, 'SkyBox'],
  [/^konami\b/i, 'Konami'],
  [/^futera\b/i, 'Futera'],
  [/^royal australian mint\b/i, 'Royal Australian Mint'],
  [/^the perth mint\b/i, 'The Perth Mint'],
  [/^perth mint\b/i, 'The Perth Mint'],
  [/^the royal mint\b/i, 'The Royal Mint'],
  [/^royal mint\b/i, 'The Royal Mint'],
  // Panini product lines often entered without the maker.
  [/^(donruss|prizm|select|mosaic|hoops|optic|contenders|national treasures|flawless|immaculate|revolution|chronicles|court kings|spectra|obsidian)\b/i, 'Panini'],
  [/^new balance\b/i, 'New Balance'],
  [/^under armour\b/i, 'Under Armour'],
  [/^(air )?jordan\b/i, 'Jordan'],
  [/^nike\b/i, 'Nike'],
  [/^yeezy\b/i, 'adidas'],
  [/^adidas\b/i, 'adidas'],
  [/^asics\b/i, 'ASICS'],
  [/^puma\b/i, 'Puma'],
  [/^reebok\b/i, 'Reebok'],
  [/^converse\b/i, 'Converse'],
  [/^anta\b/i, 'Anta'],
  [/^li[- ]?ning\b/i, 'Li-Ning'],
];

function makerOf(value: unknown): string | null {
  const v = clean(value).replace(/^\d{4}(-\d{2,4})?\s+/, '');
  if (!v) return null;
  for (const [re, name] of MAKERS) if (re.test(v)) return name;
  return null;
}

/**
 * Brand for Product schema: the maker (Panini, Nike...), never a set name like
 * "Panini Prizm Deep Space". Unknown makers are omitted rather than guessed.
 */
export function schemaBrand(product: Partial<Product>): string | null {
  return makerOf(product.manufacturer) || makerOf(product.brand) || makerOf((product as any).set) || makerOf(product.model) || makerOf(product.title);
}

export type SchemaSeller = { '@type': 'Organization' | 'Person'; name: string; url?: string };

/** Offer seller for Product schema from the public seller profile; null when there's no usable name. */
export function schemaSeller(seller: Record<string, any> | null | undefined, siteUrl: string, sellerId?: string): SchemaSeller | null {
  if (!seller) return null;
  const store = clean(seller.storeName || seller.businessName);
  const name = store || clean(seller.displayName);
  if (!name || isPlaceholderSellerName(name)) return null;
  return {
    '@type': store || seller.isBusiness || seller.accountType === 'business' ? 'Organization' : 'Person',
    name,
    ...(sellerId ? { url: `${siteUrl}/seller/${sellerId}` } : {}),
  };
}
