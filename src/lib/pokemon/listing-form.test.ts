import { describe, it, expect } from 'vitest';
import {
  buildTcgListingData,
  EMPTY_TCG_FORM,
  isTcgSellRequest,
  suggestTcgTitle,
  tcgFormValuesFromListing,
  TCG_GAMES,
  type TcgFormValues,
} from './listing-form';
import { tcgSpecRows } from './display';
import { POKEMON_SUBCATEGORIES, isTcgListing } from '@/lib/pokemon-listings';
import { classifyStorefront } from '@/lib/filters/availability';
import { tierGroupFor } from '@/lib/tier-bundles';

const single: TcgFormValues = {
  ...EMPTY_TCG_FORM,
  cardName: 'Charizard ex',
  setName: 'Scarlet & Violet 151',
  cardNumber: '199/165',
  rarity: 'Special Illustration Rare',
  price: '450',
  description: 'Pack fresh, sleeved since opening.',
};

describe('Pokémon sell form: building the listing', () => {
  it('files a raw Pokémon single on the Pokémon storefront with the existing spellings', () => {
    const { data, errors } = buildTcgListingData(single);
    expect(errors).toEqual({});
    expect(data).toMatchObject({
      category: 'Collector Cards',
      subCategory: 'Pokémon',
      storefrontId: 'pokemon',
      game: 'Pokémon',
      tcgKind: 'single',
      manufacturer: 'The Pokémon Company',
      cardName: 'Charizard ex',
      setName: 'Scarlet & Violet 151',
      cardNumber: '199/165',
      language: 'English',
      rarity: 'Special Illustration Rare',
      edition: 'Unlimited',
      condition: 'Near Mint (NM)',
      gradingCompany: 'Raw',
      price: 450,
      quantity: 1,
      acceptsPayId: true,
      isNegotiable: true,
      allowLocalPickup: true,
      isReverseBidding: false,
      isVault: false,
    });
    expect(POKEMON_SUBCATEGORIES).toContain(data!.subCategory);
    expect(data!.title).toBe('Pokémon Charizard ex #199/165 Scarlet & Violet 151 Special Illustration Rare');
    // No undefined values reach Firestore; graded and sealed fields are left off.
    expect(Object.values(data!).some((v) => v === undefined)).toBe(false);
    expect(data).not.toHaveProperty('grade');
    expect(data).not.toHaveProperty('certNumber');
    expect(data).not.toHaveProperty('sealedType');
    expect(data).not.toHaveProperty('multiCardTier');
  });

  it('every game is a TCG listing: shown on the Pokémon storefront and kept off basketball feeds', () => {
    for (const g of TCG_GAMES) {
      const { data } = buildTcgListingData({ ...single, game: g.id, otherGame: 'Lorcana', cardName: 'Some Card' });
      expect(data?.subCategory).toBe(g.subCategory);
      expect(isTcgListing(data)).toBe(true);
      // Even if storefrontId were lost, the game name alone still routes it to /pokemon.
      expect(isTcgListing({ ...data, storefrontId: undefined })).toBe(true);
      expect(classifyStorefront({ ...data } as any)).toBe('pokemon');
      expect(tierGroupFor(data!.category)).toBe('cards');
    }
    expect(buildTcgListingData({ ...single, game: 'yugioh' }).data?.subCategory).toBe('Yu-Gi-Oh!');
    expect(buildTcgListingData({ ...single, game: 'other', otherGame: 'Lorcana' }).data?.game).toBe('Lorcana');
  });

  it('graded slabs keep company, grade and cert; condition is Graded', () => {
    const { data, errors } = buildTcgListingData({ ...single, kind: 'graded', gradingCompany: 'TAG', grade: '10', certNumber: ' 12345678 ' });
    expect(errors).toEqual({});
    expect(data).toMatchObject({ tcgKind: 'graded', gradingCompany: 'TAG', grade: '10', certNumber: '12345678', condition: 'Graded' });
    expect(data!.title).toMatch(/TAG 10$/);
  });

  it('sealed product keeps the product type and drops card-only fields', () => {
    const { data, errors } = buildTcgListingData({ ...single, kind: 'sealed', cardName: '', setName: 'Prismatic Evolutions', sealedType: 'Elite Trainer Box (ETB)', cardNumber: '1', rarity: 'Holo Rare' });
    expect(errors).toEqual({});
    expect(data).toMatchObject({ tcgKind: 'sealed', sealedType: 'Elite Trainer Box (ETB)', condition: 'Sealed', gradingCompany: 'Raw' });
    expect(data).not.toHaveProperty('cardNumber');
    expect(data).not.toHaveProperty('rarity');
    expect(data).not.toHaveProperty('edition');
    expect(data!.title).toBe('Pokémon Prismatic Evolutions Elite Trainer Box (ETB) Sealed');
  });

  it('a typed title wins over the built one; Japanese and 1st Edition show in the built title', () => {
    expect(buildTcgListingData({ ...single, title: '  My   custom title ' }).data?.title).toBe('My custom title');
    expect(suggestTcgTitle({ ...single, language: 'Japanese', edition: '1st Edition', rarity: 'Common' })).toBe('Pokémon Charizard ex #199/165 Scarlet & Violet 151 1st Edition Japanese');
  });

  it('keeps a Bronze/Silver/Gold choice, including an explicit clear', () => {
    expect(buildTcgListingData({ ...single, multiCardTier: 'gold' }).data?.multiCardTier).toBe('gold');
    expect(buildTcgListingData({ ...single, multiCardTier: null }).data?.multiCardTier).toBeNull();
  });

  it('validates the fields that matter for each kind', () => {
    expect(Object.keys(buildTcgListingData({ ...single, cardName: '', price: '0', quantity: '1.5', year: '1890' }).errors).sort())
      .toEqual(['cardName', 'price', 'quantity', 'year']);
    expect(Object.keys(buildTcgListingData({ ...single, kind: 'graded', grade: '' }).errors)).toEqual(['grade']);
    expect(Object.keys(buildTcgListingData({ ...single, kind: 'sealed', cardName: '', setName: '' }).errors)).toEqual(['setName']);
    expect(Object.keys(buildTcgListingData({ ...single, game: 'other', otherGame: '' }).errors)).toEqual(['otherGame']);
    expect(buildTcgListingData({ ...single, price: '$1,250.555' }).data?.price).toBe(1250.56);
    expect(buildTcgListingData({ ...single, price: '200000' }).errors.price).toBeTruthy();
  });
});

describe('Pokémon sell form: editing', () => {
  it('round-trips a listing it saved', () => {
    const { data } = buildTcgListingData({ ...single, kind: 'graded', gradingCompany: 'CGC', grade: '9.5', language: 'Japanese', edition: '1st Edition', multiCardTier: 'silver', isNegotiable: false });
    const back = tcgFormValuesFromListing(data as any);
    expect(back).toMatchObject({ kind: 'graded', game: 'pokemon', gradingCompany: 'CGC', grade: '9.5', language: 'Japanese', edition: '1st Edition', cardName: 'Charizard ex', setName: 'Scarlet & Violet 151', price: '450', multiCardTier: 'silver', isNegotiable: false });
  });

  it('reads older TCG listings that only have a title and sub-category', () => {
    expect(tcgFormValuesFromListing({ title: 'Blue-Eyes White Dragon', subCategory: 'Yu-Gi-Oh!', price: 30, condition: 'Near Mint' })).toMatchObject({ game: 'yugioh', kind: 'single', condition: 'Near Mint (NM)', price: '30' });
    expect(tcgFormValuesFromListing({ title: 'Charizard', subCategory: 'Pokemon', gradingCompany: 'PSA', grade: '9' })).toMatchObject({ game: 'pokemon', kind: 'graded', gradingCompany: 'PSA' });
    expect(tcgFormValuesFromListing({ title: 'Booster box', subCategory: 'Other Trading Card Games', game: 'Lorcana', sealedType: 'Booster Box' })).toMatchObject({ game: 'other', otherGame: 'Lorcana', kind: 'sealed' });
  });
});

describe('Pokémon listing page rows', () => {
  it('shows set, language, rarity and edition for TCG listings only', () => {
    const { data } = buildTcgListingData({ ...single, edition: 'Shadowless' });
    expect(tcgSpecRows(data as any).map((r) => r.label)).toEqual(['Game', 'Card', 'Set', 'Language', 'Rarity', 'Edition', 'Condition']);
    expect(tcgSpecRows({ title: 'LeBron James Prizm', category: 'Collector Cards', subCategory: 'Basketball Cards', setName: 'Prizm' })).toEqual([]);
  });
});

describe('main sell form hand-off', () => {
  const qs = (s: string) => new URLSearchParams(s);
  it('sends TCG links to the Pokémon form, but not basketball ones', () => {
    expect(isTcgSellRequest(qs('category=Collector+Cards&subCategory=Pok%C3%A9mon&storefront=pokemon'))).toBe(true);
    expect(isTcgSellRequest(qs('subCategory=Yu-Gi-Oh!'))).toBe(true);
    expect(isTcgSellRequest(qs('subCategory=Pokemon'))).toBe(true);
    expect(isTcgSellRequest(qs('category=Collector+Cards&subCategory=Basketball+Cards'))).toBe(false);
    expect(isTcgSellRequest(qs('subCategory=Magic'))).toBe(false); // Orlando Magic
    expect(isTcgSellRequest(qs(''))).toBe(false);
  });
});
