/**
 * Benched Pokémon sell form (benched.au/pokemon/sell, pokemon.benched.au/sell):
 * validation and the listing it saves. Pure, so it is unit tested.
 *
 * Listings are filed the same way existing TCG listings are: category
 * 'Collector Cards', the game as the sub-category (the spellings the Pokémon
 * storefront pills and filters already use) and storefrontId 'pokemon', so they
 * show on the Pokémon storefront, its filters and search, and never on the
 * basketball feeds (isTcgListing).
 */
import { isTcgRedirectValue } from '@/lib/storefront-routing';
import type { BundleTier } from '@/lib/tier-bundles';

export const TCG_CATEGORY = 'Collector Cards' as const;

export type TcgGameId = 'pokemon' | 'magic' | 'yugioh' | 'onepiece' | 'other';

export interface TcgGame {
  id: TcgGameId;
  label: string;
  /** Saved as subCategory; matches the Pokémon storefront pills (e.g. /pokemon?subCategory=Pokémon). */
  subCategory: string;
  /** Saved as manufacturer (shows in the card maker filter). */
  manufacturer?: string;
}

export const TCG_GAMES: TcgGame[] = [
  { id: 'pokemon', label: 'Pokémon', subCategory: 'Pokémon', manufacturer: 'The Pokémon Company' },
  { id: 'magic', label: 'Magic: The Gathering', subCategory: 'Magic: The Gathering', manufacturer: 'Wizards of the Coast' },
  { id: 'yugioh', label: 'Yu-Gi-Oh!', subCategory: 'Yu-Gi-Oh!', manufacturer: 'Konami' },
  { id: 'onepiece', label: 'One Piece', subCategory: 'One Piece', manufacturer: 'Bandai' },
  { id: 'other', label: 'Other card game', subCategory: 'Other Trading Card Games' },
];

export type TcgKind = 'single' | 'graded' | 'sealed';

export const TCG_LANGUAGES = ['English', 'Japanese', 'Other'];
export const TCG_RARITIES = [
  'Common', 'Uncommon', 'Rare', 'Holo Rare', 'Reverse Holo', 'Double Rare', 'Ultra Rare', 'Full Art',
  'Alt Art', 'Illustration Rare', 'Special Illustration Rare', 'Secret Rare', 'Hyper Rare (Gold)', 'Promo', 'Other',
];
export const TCG_EDITIONS = ['Unlimited', '1st Edition', 'Shadowless'];
export const TCG_RAW_CONDITIONS = [
  'Near Mint (NM)', 'Lightly Played (LP)', 'Moderately Played (MP)', 'Heavily Played (HP)', 'Damaged (DMG)',
];
export const TCG_GRADERS = ['PSA', 'CGC', 'BGS', 'TAG', 'SGC', 'Other'];
export const TCG_SEALED_TYPES = [
  'Booster Box', 'Elite Trainer Box (ETB)', 'Booster Pack', 'Booster Bundle', 'Tin', 'Collection Box', 'Blister Pack', 'Theme / Starter Deck', 'Case', 'Other',
];

export interface TcgFormValues {
  kind: TcgKind;
  game: TcgGameId;
  /** Name of the game when game is 'other' (e.g. Lorcana). */
  otherGame: string;
  /** Optional: built from the fields below when left empty. */
  title: string;
  cardName: string;
  setName: string;
  cardNumber: string;
  language: string;
  rarity: string;
  edition: string;
  year: string;
  condition: string;
  gradingCompany: string;
  grade: string;
  certNumber: string;
  sealedType: string;
  price: string;
  quantity: string;
  isNegotiable: boolean;
  allowLocalPickup: boolean;
  description: string;
  /** undefined: not touched (server may default cheap cards to Bronze); null: seller cleared it. */
  multiCardTier?: BundleTier | null;
}

export const EMPTY_TCG_FORM: TcgFormValues = {
  kind: 'single',
  game: 'pokemon',
  otherGame: '',
  title: '',
  cardName: '',
  setName: '',
  cardNumber: '',
  language: 'English',
  rarity: '',
  edition: 'Unlimited',
  year: '',
  condition: 'Near Mint (NM)',
  gradingCompany: 'PSA',
  grade: '',
  certNumber: '',
  sealedType: 'Booster Box',
  price: '',
  quantity: '1',
  isNegotiable: true,
  allowLocalPickup: true,
  description: '',
};

/** Listing fields saved for a TCG listing (passed to saveDraftListing). */
export interface TcgListingData {
  title: string;
  description: string;
  price: number;
  quantity: number;
  category: typeof TCG_CATEGORY;
  subCategory: string;
  storefrontId: 'pokemon';
  game: string;
  tcgKind: TcgKind;
  condition: string;
  manufacturer?: string;
  cardName?: string;
  setName?: string;
  cardNumber?: string;
  language?: string;
  rarity?: string;
  edition?: string;
  year?: number;
  gradingCompany: string;
  grade?: string;
  certNumber?: string;
  sealedType?: string;
  multiCardTier?: BundleTier | null;
  allowLocalPickup: boolean;
  acceptsPayId: true;
  isNegotiable: boolean;
  isReverseBidding: false;
  autoRepricingEnabled: false;
  isVault: false;
}

const clean = (s: string | undefined | null) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function gameById(id: TcgGameId): TcgGame {
  return TCG_GAMES.find((g) => g.id === id) || TCG_GAMES[0];
}

export function gameLabel(v: Pick<TcgFormValues, 'game' | 'otherGame'>): string {
  if (v.game === 'other') return clean(v.otherGame) || 'Trading card game';
  return gameById(v.game).label;
}

/** "Charizard ex 199/165 · Scarlet & Violet 151 · Special Illustration Rare · PSA 10" style title. */
export function suggestTcgTitle(v: TcgFormValues): string {
  const game = gameLabel(v);
  const lang = v.language === 'Japanese' ? 'Japanese' : '';
  if (v.kind === 'sealed') {
    const name = clean(v.cardName);
    const named = `${clean(v.setName)} ${name}`.toLowerCase().replace(/é/g, 'e');
    const showGame = !named.includes(game.toLowerCase().replace(/é/g, 'e'));
    const parts = [showGame ? game : '', clean(v.setName), name, clean(v.sealedType), lang, 'Sealed'];
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 140);
  }
  const number = clean(v.cardNumber);
  const parts = [
    game,
    clean(v.cardName),
    number ? (number.startsWith('#') ? number : `#${number}`) : '',
    clean(v.setName),
    v.edition && v.edition !== 'Unlimited' ? v.edition : '',
    v.rarity && v.rarity !== 'Other' && v.rarity !== 'Common' && v.rarity !== 'Uncommon' ? v.rarity : '',
    lang,
    v.kind === 'graded' && v.gradingCompany ? `${v.gradingCompany === 'Other' ? 'Graded' : v.gradingCompany} ${clean(v.grade)}`.trim() : '',
  ];
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 140);
}

/** Validate the Pokémon sell form and build the listing. */
export function buildTcgListingData(v: TcgFormValues): { data: TcgListingData | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const game = gameById(v.game);
  if (v.game === 'other' && clean(v.otherGame).length < 2) errors.otherGame = 'Name the card game (e.g. Lorcana).';

  const cardName = clean(v.cardName);
  if (v.kind !== 'sealed' && cardName.length < 2) errors.cardName = v.game === 'pokemon' ? 'Add the card or Pokémon name.' : 'Add the card name.';
  if (v.kind === 'sealed' && !clean(v.setName) && cardName.length < 2) errors.setName = 'Add the set or product name.';

  const title = clean(v.title) || suggestTcgTitle(v);
  if (title.length < 3) errors.title = 'Add a title (at least 3 characters).';
  if (title.length > 140) errors.title = 'Keep the title under 140 characters.';

  const price = Number(String(v.price).replace(/[$,\s]/g, ''));
  if (!(price > 0)) errors.price = 'Set a price above $0.';
  else if (price > 100000) errors.price = 'Prices above $100,000 can’t be listed.';

  const quantity = Number(clean(v.quantity) || 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) errors.quantity = 'Quantity must be a whole number from 1 to 999.';

  let year: number | undefined;
  if (clean(v.year)) {
    year = Number(clean(v.year));
    if (!Number.isInteger(year) || year < 1990 || year > new Date().getFullYear() + 1) errors.year = 'Enter a year like 1999.';
  }

  const graded = v.kind === 'graded';
  if (graded && !TCG_GRADERS.includes(v.gradingCompany)) errors.gradingCompany = 'Choose the grading company.';
  if (graded && !clean(v.grade)) errors.grade = 'Add the grade shown on the slab (e.g. 10).';
  if (v.kind === 'single' && !TCG_RAW_CONDITIONS.includes(v.condition)) errors.condition = 'Choose a condition.';
  if (v.kind === 'sealed' && !TCG_SEALED_TYPES.includes(v.sealedType)) errors.sealedType = 'Choose the product type.';

  if (Object.keys(errors).length) return { data: null, errors };

  const opt = (s: string) => (clean(s) ? clean(s) : undefined);
  const isCard = v.kind !== 'sealed';
  const data: TcgListingData = {
    title,
    description: v.description.trim(),
    price: Math.round(price * 100) / 100,
    quantity,
    category: TCG_CATEGORY,
    subCategory: game.subCategory,
    storefrontId: 'pokemon',
    game: gameLabel(v),
    tcgKind: v.kind,
    condition: v.kind === 'single' ? v.condition : graded ? 'Graded' : 'Sealed',
    manufacturer: game.manufacturer,
    cardName: opt(cardName),
    setName: opt(v.setName),
    cardNumber: isCard ? opt(v.cardNumber) : undefined,
    language: opt(v.language),
    rarity: isCard ? opt(v.rarity) : undefined,
    edition: isCard ? v.edition || 'Unlimited' : undefined,
    year,
    gradingCompany: graded ? v.gradingCompany : 'Raw',
    grade: graded ? opt(v.grade) : undefined,
    certNumber: graded ? opt(v.certNumber) : undefined,
    sealedType: v.kind === 'sealed' ? v.sealedType : undefined,
    multiCardTier: v.multiCardTier,
    allowLocalPickup: v.allowLocalPickup,
    acceptsPayId: true,
    isNegotiable: v.isNegotiable,
    isReverseBidding: false,
    autoRepricingEnabled: false,
    isVault: false,
  };
  // Drop undefined so Firestore never sees them.
  for (const k of Object.keys(data) as (keyof TcgListingData)[]) if (data[k] === undefined) delete data[k];
  return { data, errors };
}

function gameIdFor(listing: Record<string, any>): { game: TcgGameId; otherGame: string } {
  const values = [listing.subCategory, listing.game, listing.brand, listing.title].map((s) => String(s ?? ''));
  const hay = values.join(' ');
  if (/pok[eé]mon/i.test(hay)) return { game: 'pokemon', otherGame: '' };
  if (/magic\s*:?\s*the\s*gathering|\bmtg\b/i.test(hay)) return { game: 'magic', otherGame: '' };
  if (/yu-?gi-?oh|\byugioh\b/i.test(hay)) return { game: 'yugioh', otherGame: '' };
  if (/\bone\s*piece\b/i.test(hay)) return { game: 'onepiece', otherGame: '' };
  const named = clean(listing.game);
  return { game: 'other', otherGame: named && !/^trading card game$/i.test(named) ? named : '' };
}

/** Form values for editing an existing listing (older TCG listings may lack most fields). */
export function tcgFormValuesFromListing(listing: Record<string, any> | null | undefined): TcgFormValues {
  if (!listing) return { ...EMPTY_TCG_FORM };
  const graderRaw = clean(listing.gradingCompany);
  const graded = listing.tcgKind === 'graded' || (graderRaw !== '' && graderRaw.toLowerCase() !== 'raw');
  const kind: TcgKind = listing.tcgKind === 'sealed' || clean(listing.sealedType) ? 'sealed' : graded ? 'graded' : 'single';
  const { game, otherGame } = gameIdFor(listing);
  const pick = (list: string[], value: unknown, fallback: string) => (list.includes(clean(value as string)) ? clean(value as string) : fallback);
  return {
    ...EMPTY_TCG_FORM,
    kind,
    game,
    otherGame,
    title: clean(listing.title),
    cardName: clean(listing.cardName),
    setName: clean(listing.setName),
    cardNumber: clean(listing.cardNumber),
    language: pick(TCG_LANGUAGES, listing.language, 'English'),
    rarity: pick(TCG_RARITIES, listing.rarity, ''),
    edition: pick(TCG_EDITIONS, listing.edition, 'Unlimited'),
    year: listing.year ? String(listing.year) : '',
    condition: pick(TCG_RAW_CONDITIONS, listing.condition, EMPTY_TCG_FORM.condition),
    gradingCompany: graded ? pick(TCG_GRADERS, graderRaw, 'Other') : EMPTY_TCG_FORM.gradingCompany,
    grade: clean(listing.grade),
    certNumber: clean(listing.certNumber),
    sealedType: pick(TCG_SEALED_TYPES, listing.sealedType, EMPTY_TCG_FORM.sealedType),
    price: listing.price ? String(listing.price) : '',
    quantity: listing.quantity ? String(listing.quantity) : '1',
    isNegotiable: listing.isNegotiable !== false,
    allowLocalPickup: listing.allowLocalPickup !== false,
    description: String(listing.description ?? ''),
    multiCardTier: listing.multiCardTier === undefined ? undefined : listing.multiCardTier || null,
  };
}

/** A /sell/create link or listing that belongs in the Pokémon sell form. */
export function isTcgSellRequest(params: { get(name: string): string | null }): boolean {
  if (params.get('storefront') === 'pokemon') return true;
  return isTcgRedirectValue(params.get('subCategory')) || isTcgRedirectValue(params.get('category'));
}
