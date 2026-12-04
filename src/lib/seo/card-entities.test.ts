import { describe, it, expect } from 'vitest';
import type { Product } from '@/lib/types';
import {
  MIN_ENTITY_ITEMS, buildEntityIndex, entityDescription, entityLastModified, entityQualifies, entityTitle, entityWriteup,
  extractPlayerName, extractSet, isRookieCard, isValidEntitySlug, parallelLabel, playerSlug, priceStats, qualifyingEntities,
  slugify, summarizeEntity, toCardSale,
} from './card-entities';

const card = (id: string, title: string, extra: Record<string, any> = {}): Product => ({
  id, title, price: 10, category: 'Collector Cards', status: 'available', isDraft: false, sellerId: 's', sellerName: 'S',
  description: '', imageUrls: [], ...extra,
} as unknown as Product);

const sold = (id: string, title: string, price: number, soldAtSecs: number, extra: Record<string, any> = {}): Product =>
  card(id, title, { status: 'sold', price, soldAt: { seconds: soldAtSecs }, ...extra });

describe('slugify', () => {
  it('drops accents and apostrophes and joins with single dashes', () => {
    expect(slugify('Victor Wembanyama')).toBe('victor-wembanyama');
    expect(slugify('Alperen Şengün')).toBe('alperen-sengun');
    expect(slugify("Shaquille O'Neal")).toBe('shaquille-oneal');
    expect(slugify('Pacôme  Dadiet')).toBe('pacome-dadiet');
    expect(slugify('2023-24 Panini Prizm Basketball')).toBe('2023-24-panini-prizm-basketball');
    expect(slugify('  --A & B--  ')).toBe('a-and-b');
    expect(slugify('')).toBe('');
  });
  it('validates route params', () => {
    expect(isValidEntitySlug('victor-wembanyama')).toBe(true);
    for (const bad of ['', 'Victor', 'a--b', '-a', 'a-', 'a/b', '../x', 'a b', 'x'.repeat(81), undefined, 5]) expect(isValidEntitySlug(bad)).toBe(false);
  });
});

describe('extractPlayerName', () => {
  const names: [string, string | null][] = [
    ['2023-24 Panini Phoenix Bilal Coulibaly #285 Red Parallel /275 RC', 'Bilal Coulibaly'],
    ['2024 Panini Donruss Optic OG Anunoby Red Laser /299 #51', 'OG Anunoby'],
    ['2024-25 Topps Chrome Victor Wembanyama Countdown Complete', 'Victor Wembanyama'],
    ['2023 Panini Phoenix Paragon Victor Wembanyama #13', 'Victor Wembanyama'],
    ["1993-94 Topps Stadium Club Rising Stars Shaquille O'Neal #5 of 12", "Shaquille O'Neal"],
    ['2024-25 Panini Donruss Optic Pacôme Dadiet Rated Rookie #264', 'Pacôme Dadiet'],
    ['2020 Panini Prizm RJ Barrett #241 Green Prizm', 'RJ Barrett'],
    ['2021-22 Panini Chronicles Essentials Kessler Edwards #328 Blue /99 RC', 'Kessler Edwards'],
    ['2022 Panini Prizm Trae Young #5', 'Trae Young'],
    ['2022 Panini Prizm Jalen Green #5 Silver', 'Jalen Green'],
    ['2022-23 Panini Prizm Jaren Jackson Jr. #5', 'Jaren Jackson Jr.'],
    ['Chet Holmgren', 'Chet Holmgren'],
    ['Alperen Şengün', 'Alperen Şengün'],
    ['Stephen Castle Astro Rookie', 'Stephen Castle'],
    ['Yao Ming Legend ', 'Yao Ming'],
    // not a player
    ['Trading Card', null],
    ['Trading Card - Near Mint', null],
    ['2024 Panini Prizm Golden State Warriors team card', null],
    ['2024 Panini Prizm #25', null],
    ['Michael', null],
    ['LOT OF 20 BASKETBALL CARDS', null],
    ['', null],
  ];
  it.each(names)('%s -> %s', (title, expected) => expect(extractPlayerName({ title })).toBe(expected));

  it('uses the player field only when the title carries that name', () => {
    expect(extractPlayerName({ title: '2024 Panini Prizm Luka Doncic Dominance #5', player: 'Luka Doncic' })).toBe('Luka Doncic');
    expect(extractPlayerName({ title: '2024 Panini Prizm Dominance #5', player: 'Luka Doncic' })).toBeNull();
    expect(extractPlayerName({ title: 'Card', player: 'Unknown' })).toBeNull();
  });
  it('accepts a three-word name from the player field', () => {
    expect(extractPlayerName({ title: '2024 Panini Prizm Shai Gilgeous Alexander #5', player: 'Shai Gilgeous Alexander' })).toBe('Shai Gilgeous Alexander');
  });
  it('gives accented and plain spellings the same slug', () => {
    expect(playerSlug('Alperen Şengün')).toBe(playerSlug('Alperen Sengun'));
  });
});

describe('extractSet', () => {
  it('builds year + maker + product line + Basketball, ignoring inserts and the player', () => {
    expect(extractSet({ title: '2023-24 Panini Prizm Victor Wembanyama #136 Silver Prizm RC' })).toEqual({ slug: '2023-24-panini-prizm-basketball', name: '2023-24 Panini Prizm Basketball' });
    expect(extractSet({ title: '2024 Panini Donruss Optic OG Anunoby Red Laser /299 #51' })?.slug).toBe('2024-panini-donruss-optic-basketball');
    expect(extractSet({ title: '2020 Panini Contenders Draft Class Immanuel Quickley #10' })?.slug).toBe('2020-panini-contenders-basketball');
    expect(extractSet({ title: '2023-24 Topps Chrome Countdown Complete Victor Wembanyama #CC-1' })?.slug).toBe('2023-24-topps-chrome-basketball');
    expect(extractSet({ title: '2025 Topps 8-Bit Ballers Carter Bryant #8B-40' })?.slug).toBe('2025-topps-8-bit-ballers-basketball');
    expect(extractSet({ title: '1993-94 Topps Stadium Club Rising Stars Shaquille O\'Neal #5 of 12' })?.slug).toBe('1993-94-topps-stadium-club-basketball');
  });
  it('treats a maker that is also the product line once', () => {
    expect(extractSet({ title: '1986-87 Fleer Michael Jordan #57' })?.name).toBe('1986-87 Fleer Basketball');
  });
  it('falls back to the year, maker and model fields when the title has no set', () => {
    expect(extractSet({ title: 'Victor Wembanyama rookie', year: 2023, brand: 'Panini', model: 'Prizm' })?.slug).toBe('2023-panini-prizm-basketball');
    expect(extractSet({ title: 'Victor Wembanyama rookie', year: 2023, brand: 'Panini', model: 'Panini Prizm' })?.slug).toBe('2023-panini-prizm-basketball');
  });
  it('returns null without a year or a product line', () => {
    expect(extractSet({ title: 'Chet Holmgren' })).toBeNull();
    expect(extractSet({ title: '2023 Panini Chet Holmgren' })).toBeNull();
    expect(extractSet({ title: 'Panini Prizm Chet Holmgren' })).toBeNull();
  });
});

describe('rookie and parallel labels', () => {
  it('reads RC and Rookie from the title', () => {
    expect(isRookieCard('2023-24 Panini Phoenix Bilal Coulibaly #285 RC')).toBe(true);
    expect(isRookieCard('Stephen Castle Astro Rookie')).toBe(true);
    expect(isRookieCard('2024 Panini Prizm Devin Vassell #25')).toBe(false);
    expect(isRookieCard('2024 Panini Prizm Arcade #5')).toBe(false);
  });
  it('labels parallels from the words and serial number after the name', () => {
    expect(parallelLabel({ title: '2023-24 Panini Phoenix Bilal Coulibaly #285 Red Parallel /275 RC' })).toBe('Red /275');
    expect(parallelLabel({ title: '2024 Panini Donruss Optic OG Anunoby Red Laser /299 #51' })).toBe('Red Laser /299');
    expect(parallelLabel({ title: '2020 Panini Prizm RJ Barrett #241 Green Prizm' })).toBe('Green Prizm');
    expect(parallelLabel({ title: '2024 Panini Prizm Devin Vassell #25' })).toBeNull();
    expect(parallelLabel({ title: '2024 Panini Prizm Devin Vassell #25 Prizm' })).toBeNull();
    expect(parallelLabel({ title: 'x', parallel: 'Silver Prizm' })).toBe('Silver Prizm');
    expect(parallelLabel({ title: '2023 Panini Prizm Devin Vassell', parallel: 'none' })).toBeNull();
  });
});

describe('price stats', () => {
  it('computes count, min, max and median, ignoring bad values', () => {
    expect(priceStats([10, 30, 20, 0, NaN])).toEqual({ count: 3, min: 10, max: 30, median: 20 });
    expect(priceStats([10, 20])).toEqual({ count: 2, min: 10, max: 20, median: 15 });
    expect(priceStats([])).toBeNull();
  });
});

describe('toCardSale', () => {
  it('keeps real Benched sales and drops external, unpriced and undated ones', () => {
    expect(toCardSale(sold('a', 'T', 25, 1000))).toEqual({ id: 'a', title: 'T', price: 25, soldAtMs: 1_000_000 });
    expect(toCardSale(sold('a', 'T', 25, 1000, { externalUrl: 'https://fb.com/x' }))).toBeNull();
    expect(toCardSale(sold('a', 'T', 0, 1000))).toBeNull();
    expect(toCardSale(card('a', 'T', { status: 'sold', soldAt: null, updatedAt: null }))).toBeNull();
    expect(toCardSale(card('a', 'T', { status: 'sold', soldAt: null, updatedAt: { seconds: 5 } }))?.soldAtMs).toBe(5000);
    expect(toCardSale(card('a', 'T'))).toBeNull();
  });
});

describe('entity index and the threshold', () => {
  const live = [
    card('1', '2023-24 Panini Prizm Victor Wembanyama #1 RC', { price: 40 }),
    card('2', '2023-24 Panini Prizm Victor Wembanyama #2 Silver Prizm', { price: 60 }),
    card('3', '2023-24 Panini Prizm Chet Holmgren #3', { price: 10 }),
    card('4', '2022-23 Panini Prizm Devin Vassell #4', { price: 5 }),
    card('5', 'Pikachu', { category: 'Pokémon Cards', price: 5 }),
    card('6', '2023-24 Panini Prizm Victor Wembanyama draft', { status: 'draft', price: 5 }),
    card('7', '2023-24 Panini Prizm Victor Wembanyama #7', { price: 0 }),
    card('8', '2023-24 NFL Prizm Josh Allen #8', { subCategory: 'Football Cards' }),
    card('9', 'Nike Dunk Low', { category: 'Sneakers' }),
  ];
  const soldCards = [
    sold('s1', '2023-24 Panini Prizm Victor Wembanyama #9', 80, 2000),
    sold('s2', '2023-24 Panini Prizm Chet Holmgren #10', 12, 3000),
    sold('s3', '2023-24 Panini Prizm Devin Vassell', 9, 4000, { externalUrl: 'https://facebook.com/x' }),
  ];
  const index = buildEntityIndex(live, soldCards);

  it('groups live and sold listings by player and set, ignoring drafts, $0, TCG, sneakers and other sports', () => {
    const w = index.players.get('victor-wembanyama')!;
    expect(w.live.map((p) => p.id)).toEqual(expect.arrayContaining(['1', '2']));
    expect(w.live).toHaveLength(2);
    expect(w.sold.map((s) => s.id)).toEqual(['s1']);
    expect(index.players.has('pikachu')).toBe(false);
    expect(index.players.has('josh-allen')).toBe(false);
    expect(index.players.get('devin-vassell')!.sold).toHaveLength(0); // the Facebook one is not a Benched sale
    const set = index.sets.get('2023-24-panini-prizm-basketball')!;
    expect(set.live).toHaveLength(3);
    expect(set.sold).toHaveLength(2);
  });

  it('qualifies a page only with at least MIN_ENTITY_ITEMS live + sold listings', () => {
    expect(MIN_ENTITY_ITEMS).toBe(3);
    expect(entityQualifies(index.players.get('victor-wembanyama'))).toBe(true); // 2 live + 1 sold
    expect(entityQualifies(index.players.get('chet-holmgren'))).toBe(false); // 1 live + 1 sold
    expect(entityQualifies(index.players.get('devin-vassell'))).toBe(false);
    expect(entityQualifies(index.sets.get('2023-24-panini-prizm-basketball'))).toBe(true);
    expect(entityQualifies(index.sets.get('2022-23-panini-prizm-basketball'))).toBe(false);
    expect(entityQualifies(undefined)).toBe(false);
    expect(entityQualifies({ live: [], sold: [] }, 0)).toBe(true);
  });

  it('lists only qualifying entities, biggest first', () => {
    expect(qualifyingEntities(index.players).map((e) => e.slug)).toEqual(['victor-wembanyama']);
    expect(qualifyingEntities(index.sets).map((e) => e.slug)).toEqual(['2023-24-panini-prizm-basketball']);
    expect(qualifyingEntities(index.players, 1).map((e) => e.slug)).toEqual(['victor-wembanyama', 'chet-holmgren', 'devin-vassell']);
  });

  it('counts a listing once even if it appears in both lists', () => {
    const dup = buildEntityIndex([card('x', '2023 Panini Prizm Ja Morant #1')], [sold('x', '2023 Panini Prizm Ja Morant #1', 5, 100)]);
    expect(dup.players.get('ja-morant')!.live).toHaveLength(1);
    expect(dup.players.get('ja-morant')!.sold).toHaveLength(0);
  });

  it('uses the most common spelling of a name', () => {
    const idx = buildEntityIndex([
      card('a', '2023 Panini Prizm Alperen Sengun #1'), card('b', '2023 Panini Prizm Alperen Şengün #2'), card('c', '2023 Panini Prizm Alperen Şengün #3'),
    ], []);
    expect(idx.players.get('alperen-sengun')!.name).toBe('Alperen Şengün');
  });

  it('writes a factual summary from the data only', () => {
    const w = index.players.get('victor-wembanyama')!;
    const s = summarizeEntity(w);
    expect(s.liveStats).toEqual({ count: 2, min: 40, max: 60, median: 50 });
    expect(s.soldStats).toEqual({ count: 1, min: 80, max: 80, median: 80 });
    expect(s.rookieCount).toBe(1);
    expect(s.parallels).toEqual([['Silver Prizm', 1]]);
    const text = entityWriteup(w, s).join(' ');
    expect(text).toContain('2 live listings of Victor Wembanyama cards');
    expect(text).toContain('from $40 to $60 AUD (median $50)');
    expect(text).toContain('1 is listed as a rookie card (RC).');
    expect(text).toContain('Silver Prizm (1)');
    expect(text).toContain('1 card of this kind has sold on Benched, for $80 AUD');
    expect(text).not.toMatch(/ebay/i);
    expect(entityTitle(w)).toBe('Victor Wembanyama Cards for Sale in Australia');
    const desc = entityDescription(w, s);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(desc).toContain('2 live listings from $40 to $60 AUD');
  });

  it('says "priced at" when every live listing has the same price', () => {
    const e = { ...index.players.get('chet-holmgren')!, sold: [] };
    expect(entityWriteup(e, summarizeEntity(e))[0]).toBe('Benched has 1 live listing of Chet Holmgren cards, priced at $10 AUD.');
  });

  it('says so when there are no sales or no live listings', () => {
    const c = index.players.get('chet-holmgren')!;
    expect(entityWriteup({ ...c, sold: [] }, summarizeEntity({ ...c, sold: [] })).join(' ')).toContain('No sales of these cards have been recorded on Benched yet.');
    const noLive = { ...c, live: [] };
    expect(entityWriteup(noLive, summarizeEntity(noLive))[0]).toContain('no live listings');
  });

  it('gives sitemap entries a lastmod from the newest listing or sale', () => {
    const w = index.players.get('victor-wembanyama')!;
    expect(entityLastModified([w])?.getTime()).toBe(2_000_000);
    expect(entityLastModified([{ live: [], sold: [] }])).toBeUndefined();
  });
});
