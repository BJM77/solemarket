/**
 * Meta descriptions for public marketing, browse and profile pages.
 * Target 120–160 characters, unique per page, and only facts we can stand behind.
 */
import { metaDescription } from './text';

export const META_DESCRIPTION_MIN = 120;
export const META_DESCRIPTION_MAX = 160;

/** Shared close used on public browse and landing pages. */
export const PAY_CLOSE = 'Pay by PayID or cash, in Perth or Australia-wide.';
export const PAY_SELLER_CLOSE = 'Pay the seller by PayID or cash, in Perth or Australia-wide.';

/**
 * Keep a description in the 120–160 character window without inventing product facts.
 * Short text gets a factual Australia/Benched closer; long text is trimmed on a word boundary.
 */
export function fitMetaDescription(text: string | undefined | null): string {
  let clean = String(text || '').replace(/\s+/g, ' ').trim();
  const pads = [
    ' Listed in Australia.',
    ' From sellers on Benched, Australia’s collector marketplace.',
  ];
  for (const pad of pads) {
    if (clean.length >= META_DESCRIPTION_MIN) break;
    const marker = pad.trim().replace(/[.]+$/, '');
    if (marker && clean.includes(marker)) continue;
    clean = `${clean.replace(/[.]+$/, '')}.${pad}`;
  }
  if (clean.length <= META_DESCRIPTION_MAX) return clean;
  // Prefer a sentence ending only when the result still meets the 120-character floor.
  const slice = clean.slice(0, META_DESCRIPTION_MAX);
  const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (sentenceEnd + 1 >= META_DESCRIPTION_MIN) return slice.slice(0, sentenceEnd + 1);
  // Cut on a whole word, no ellipsis (search engines and share cards add their own).
  const whole = /\s/.test(clean.charAt(META_DESCRIPTION_MAX)) ? slice : slice.replace(/\s+\S*$/, '');
  return whole.replace(/[\s,;:–(-]+$/, '');
}

export function browseCardsDescription(q?: string, category?: string): string {
  const query = String(q || '').trim();
  const cat = String(category || '').trim();
  if (query && cat) {
    return fitMetaDescription(`Basketball cards matching “${query}” in ${cat}, listed by Australian collectors on Benched. ${PAY_CLOSE}`);
  }
  if (query) {
    return fitMetaDescription(`Basketball cards matching “${query}” from Australian collectors on Benched. ${PAY_CLOSE}`);
  }
  if (cat) {
    return fitMetaDescription(`Shop ${cat} basketball cards from Australian collectors on Benched, raw and graded. ${PAY_CLOSE}`);
  }
  return fitMetaDescription(`Buy and sell NBA, WNBA and NBL basketball cards in Australia, raw and graded, from local collectors. ${PAY_CLOSE}`);
}

export function browseShoesDescription(q?: string, category?: string): string {
  const query = String(q || '').trim();
  const cat = String(category || '').trim();
  if (query && cat) {
    return fitMetaDescription(`Sneakers matching “${query}” in ${cat}, listed by Australian sellers on Benched. ${PAY_CLOSE}`);
  }
  if (query) {
    return fitMetaDescription(`Sneakers matching “${query}” from Australian sellers on Benched. ${PAY_CLOSE}`);
  }
  if (cat) {
    return fitMetaDescription(`Shop ${cat} sneakers from Australian sellers on Benched. ${PAY_CLOSE}`);
  }
  return fitMetaDescription(`Buy and sell sneakers in Australia: Nike, Jordan, adidas, New Balance and more, from local sellers. ${PAY_CLOSE}`);
}

export function browseAllDescription(q?: string, category?: string): string {
  const query = String(q || '').trim();
  const cat = String(category || '').trim();
  if (query && cat) {
    return fitMetaDescription(`Listings matching “${query}” in ${cat} from Australian sellers on Benched. ${PAY_CLOSE}`);
  }
  if (query) {
    return fitMetaDescription(`Listings matching “${query}” from Australian sellers on Benched, including basketball cards, sneakers and coins. ${PAY_CLOSE}`);
  }
  if (cat) {
    return fitMetaDescription(`Shop ${cat} on Benched from Australian sellers. ${PAY_CLOSE}`);
  }
  return fitMetaDescription(`Browse basketball cards, sneakers and coins on Benched from Australian sellers. ${PAY_CLOSE}`);
}

export function browsePokemonDescription(q?: string): string {
  const query = String(q || '').trim();
  if (query) {
    return fitMetaDescription(`Pokémon and trading card results for “${query}” from Australian collectors on Benched. ${PAY_CLOSE}`);
  }
  return fitMetaDescription(`Buy and sell Pokémon cards, graded slabs and sealed product from Australian collectors. ${PAY_CLOSE}`);
}

export function browseCoinsDescription(q?: string, heading?: string): string {
  const query = String(q || '').trim();
  if (query) {
    return fitMetaDescription(`Coin and bullion listings matching “${query}” from Australian sellers on Benched Coins. ${PAY_CLOSE}`);
  }
  const subject = String(heading || 'coins and bullion').replace(/^all /i, '').trim() || 'coins and bullion';
  return fitMetaDescription(`Browse ${subject.toLowerCase()} from Australian sellers on Benched Coins. ${PAY_CLOSE}`);
}

export function subcategoryLandingDescription(name: string, kind: 'cards' | 'shoes' | 'listings' = 'listings'): string {
  const label = kind === 'cards' ? 'card' : kind === 'shoes' ? 'sneaker' : '';
  const noun = label ? `${label} listings` : 'listings';
  return fitMetaDescription(`Shop ${name} ${noun} from Australian collectors on Benched. ${PAY_SELLER_CLOSE}`);
}

export function brandLandingDescription(brand: string): string {
  return fitMetaDescription(`Shop ${brand} listings from Australian sellers on Benched. ${PAY_SELLER_CLOSE}`);
}

export function sectionArchiveDescription(sectionName: string, page: number, total: number): string {
  return fitMetaDescription(`Page ${page} of ${total} of live ${sectionName.toLowerCase()} listings from Australian sellers on Benched, newest first. ${PAY_CLOSE}`);
}

export function sellerProfileDescription(name: string, listingCount: number): string {
  const anonymous = !name || /^benched seller$/i.test(name);
  if (listingCount > 0) {
    const word = listingCount === 1 ? 'listing' : 'listings';
    return fitMetaDescription(`Shop ${listingCount} live ${word} from ${anonymous ? 'this seller' : name} on Benched, Australia’s collector marketplace. ${PAY_SELLER_CLOSE}`);
  }
  return fitMetaDescription(`${anonymous ? 'This seller' : name} sells basketball cards and sneakers on Benched. ${PAY_SELLER_CLOSE}`);
}

export function shopFallbackDescription(name: string): string {
  const who = String(name || '').trim() || 'this shop';
  return fitMetaDescription(`Browse live listings from ${who} on Benched. ${PAY_SELLER_CLOSE}`);
}

export function wtbListingDescription(listing: {
  title?: string;
  description?: string;
  category?: string;
  maxPrice?: number;
  desiredCondition?: string;
  location?: string;
}): string {
  const custom = String(listing.description || '').replace(/\s+/g, ' ').trim();
  if (custom.length >= META_DESCRIPTION_MIN) return fitMetaDescription(custom);

  const title = String(listing.title || '').trim() || 'this item';
  const category = String(listing.category || '').trim();
  const priceNum = Number(listing.maxPrice);
  const price = Number.isFinite(priceNum) && priceNum > 0
    ? ` up to $${Number.isInteger(priceNum) ? priceNum : priceNum.toFixed(2)} AUD`
    : '';
  const rawCond = String(listing.desiredCondition || '').trim();
  const condition = !rawCond || rawCond === 'any'
    ? ''
    : `, ${rawCond.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}`;
  const location = String(listing.location || '').trim();
  const loc = location ? `, in ${location}` : '';
  const lead = category ? `Wanted ${category}` : 'Wanted';
  return fitMetaDescription(`${lead}: ${title}${price}${condition}${loc}. Reply on Benched if you have one. Pay by PayID or cash.`);
}

export function clubListingDescription(clubName: string, tagline?: string): string {
  const custom = String(tagline || '').replace(/\s+/g, ' ').trim();
  if (custom.length >= META_DESCRIPTION_MIN) return fitMetaDescription(custom);
  return fitMetaDescription(`Shop listings from ${clubName} on Benched, Australia’s collector marketplace. ${PAY_SELLER_CLOSE}`);
}
