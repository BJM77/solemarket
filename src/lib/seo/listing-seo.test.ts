import { describe, expect, it } from 'vitest';
import { listingSeoTitle, listingSeoDescription, listingShareTitle, schemaBrand, schemaSeller, LISTING_TITLE_MAX } from './listing-seo';

describe('listingSeoTitle', () => {
  it('drops specs the title already says and raw condition words', () => {
    expect(listingSeoTitle({ title: '2024 Panini Prizm Deep Space LeBron James #5', year: 2024, brand: 'Panini Prizm Deep Space', cardNumber: '5', condition: 'Near Mint' } as any))
      .toBe('2024 Panini Prizm Deep Space LeBron James #5');
  });
  it('adds set/year to short titles and the slab grade', () => {
    expect(listingSeoTitle({ title: 'Chet Holmgren', year: 2023, brand: 'Panini Prizm', gradingCompany: 'PSA', grade: '10', condition: 'Near Mint' } as any))
      .toBe('Chet Holmgren – 2023 Panini Prizm PSA 10');
  });
  it('trims long titles on a word boundary', () => {
    const t = listingSeoTitle({ title: '2024-25 Panini Donruss Optic Pacôme Dadiet Rated Rookie Holo Silver Prizm #264', cardNumber: '264' } as any);
    expect(t.length).toBeLessThanOrEqual(LISTING_TITLE_MAX);
    expect(t.endsWith('…')).toBe(true);
    expect(t).not.toMatch(/\s…$/);
  });
  it('keeps sneaker titles without condition noise', () => {
    expect(listingSeoTitle({ title: 'Nike Kyrie 7 Play for the Future', year: 2021, brand: 'Nike', condition: 'Good' } as any))
      .toBe('Nike Kyrie 7 Play for the Future – 2021');
  });
  it('formats transactional sneaker titles with size and AUD price', () => {
    expect(listingSeoTitle({
      title: 'Kobe 6 Protro Reverse Grinch',
      category: 'Sneakers',
      brand: 'Nike',
      size: '11',
      price: 450,
    } as any)).toBe('Nike Kobe 6 Protro Reverse Grinch (Size US 11) – $450 AUD');
  });
});

describe('unique listing titles', () => {
  it('uses the product line so two same-player cards get different titles', () => {
    const hoops = listingSeoTitle({ title: 'Chet Holmgren', category: 'Collector Cards', brand: 'Panini', model: 'Panini NBA Hoops', condition: 'Near Mint' } as any);
    const mosaic = listingSeoTitle({ title: 'Chet Holmgren', category: 'Collector Cards', brand: 'Panini', model: 'Panini Mosaic - Introductions', condition: 'Near Mint' } as any);
    expect(hoops).toBe('Chet Holmgren – Panini NBA Hoops');
    expect(mosaic).toBe('Chet Holmgren – Panini Mosaic Introductions');
    expect(hoops).not.toBe(mosaic);
  });
  it('falls back to the maker when the model adds nothing', () => {
    expect(listingSeoTitle({ title: 'Colin Sexton', category: 'Collector Cards', brand: 'Panini', model: 'Panini ' } as any)).toBe('Colin Sexton – Panini');
  });
  it('adds the condition to a short raw-card title with no other details', () => {
    expect(listingSeoTitle({ title: 'Trading Card', category: 'Collector Cards', condition: 'Near Mint' } as any)).toBe('Trading Card – Near Mint');
  });
});

describe('listingShareTitle', () => {
  it('is the full product name, never cut short', () => {
    const title = 'Nike GT Cut Academy White Teal Nebula Laser Fuchsia Basketball Shoes Mens';
    const product = { title, category: 'Sneakers', size: '10', price: 100 } as any;
    expect(listingSeoTitle(product)).toContain('…');
    expect(listingShareTitle(product)).toBe(title);
  });
});

describe('listingSeoDescription', () => {
  it('ends on a whole sentence for long titles instead of an ellipsis', () => {
    const desc = listingSeoDescription({
      title: 'Antique Sail Fossil',
      category: 'Collector Cards',
      brand: 'The Pokemon Company',
      condition: 'Near Mint',
      price: 5,
      status: 'available',
    } as any);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(desc).not.toContain('…');
    expect(desc.endsWith('.')).toBe(true);
  });

  it('includes size, condition, price, and seller location for sneakers', () => {
    const desc = listingSeoDescription(
      {
        title: 'Nike Kobe 6 Protro Reverse Grinch',
        category: 'Sneakers',
        size: '11',
        condition: 'New with Box',
        price: 450,
      } as any,
      { location: 'Perth, WA' },
    );
    expect(desc).toContain('Size US 11');
    expect(desc).toContain('New with Box');
    expect(desc).toContain('$450 AUD');
    expect(desc).toContain('Perth, WA');
    expect(desc.length).toBeGreaterThanOrEqual(120);
    expect(desc.length).toBeLessThanOrEqual(160);
  });

  it('stays in the 120–160 character range for short card titles too', () => {
    const desc = listingSeoDescription({
      title: 'Tari Eason',
      condition: 'Near Mint',
      price: 2,
      status: 'available',
    } as any);
    expect(desc).toContain('Tari Eason');
    expect(desc).toContain('$2 AUD');
    expect(desc).toContain('PayID');
    expect(desc.length).toBeGreaterThanOrEqual(120);
    expect(desc.length).toBeLessThanOrEqual(160);
  });

  it('does not pitch a sale when the listing is out of stock or sold', () => {
    const oos = listingSeoDescription({
      title: 'Tari Eason',
      condition: 'Near Mint',
      price: 2,
      status: 'available',
      quantity: 0,
    } as any);
    expect(oos).toContain('out of stock');
    expect(oos).toContain('$2 AUD');
    expect(oos).not.toMatch(/^Buy /);

    const sold = listingSeoDescription({
      title: 'Tari Eason',
      condition: 'Near Mint',
      price: 2,
      status: 'sold',
    } as any);
    expect(sold).toContain('has sold');
    expect(sold).toContain('$2 AUD');
    expect(sold).not.toMatch(/Buy /);
  });
});

describe('schemaBrand (model)', () => {
  it('reads the maker from the model when brand and set are missing', () => {
    expect(schemaBrand({ title: 'Isiah Harwell', model: 'Bowman Chrome University Basketball' } as any)).toBe('Bowman');
    expect(schemaBrand({ title: 'Tari Eason' } as any)).toBeNull();
  });
  it('drops placeholder seller names', () => {
    expect(schemaSeller({ displayName: 'User' }, 'https://benched.au', 'u1')).toBeNull();
  });
});

describe('schemaBrand', () => {
  it('uses the maker, not the set name', () => {
    expect(schemaBrand({ brand: 'Panini Prizm Deep Space' } as any)).toBe('Panini');
    expect(schemaBrand({ brand: 'Pokémon Obsidian Flames' } as any)).toBe('Pokémon');
    expect(schemaBrand({ brand: 'Donruss Optic' } as any)).toBe('Panini');
    expect(schemaBrand({ manufacturer: 'Topps', brand: 'Chrome' } as any)).toBe('Topps');
    expect(schemaBrand({ title: 'Air Jordan 4 Retro Military Blue' } as any)).toBe('Jordan');
    expect(schemaBrand({ title: '2023 Panini Prizm Chet Holmgren' } as any)).toBe('Panini');
    expect(schemaBrand({ brand: 'Mystery Box', title: 'Mystery Box' } as any)).toBeNull();
    expect(schemaBrand({ brand: 'Royal Australian Mint' } as any)).toBe('Royal Australian Mint');
    expect(schemaBrand({ manufacturer: 'The Perth Mint', title: '2022 $2 Coin' } as any)).toBe('The Perth Mint');
    expect(schemaBrand({ title: 'Tari Eason' } as any)).toBeNull();
  });
});

describe('schemaSeller', () => {
  it('names the real seller and skips placeholders', () => {
    expect(schemaSeller({ storeName: 'Courtside Cards' }, 'https://benched.au', 'u1')).toEqual({ '@type': 'Organization', name: 'Courtside Cards', url: 'https://benched.au/seller/u1' });
    expect(schemaSeller({ displayName: 'Sam' }, 'https://benched.au')).toEqual({ '@type': 'Person', name: 'Sam' });
    expect(schemaSeller({ displayName: 'Unknown Seller' }, 'https://benched.au')).toBeNull();
    expect(schemaSeller(null, 'https://benched.au')).toBeNull();
  });
});
