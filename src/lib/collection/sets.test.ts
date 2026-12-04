import { describe, expect, it } from 'vitest';
import {
  buildSetRows, candidateMatchesSet, cardNumberKey, checklistToText, filterPokemonSets, formatYearLabel, numberFromTitle,
  parseChecklistText, parseYearLabel, pokemonCardsToEntries, progressSentence, sanitizeEntries, sanitizeSetInput,
  setDisplayName, suggestSets, trackedSetKey, validateSetInput, type ListingLite, type OwnedLite, type TrackedSet,
} from './sets';

const prizm: TrackedSet = {
  id: '2023-24-panini-prizm', ownerId: 'u1', year: '2023-24', setName: 'Panini Prizm', category: 'basketball',
  checklist: [], checklistSource: 'community', checklistComplete: false, createdAt: null, updatedAt: null,
};
const owned = (o: Partial<OwnedLite>): OwnedLite => ({
  id: 'c1', title: '', set: 'Prizm', brand: 'Panini', year: 2023, cardNumber: '', player: '', parallel: '', status: 'owned', frontImageUrl: '', ...o,
});
const listing = (l: Partial<ListingLite>): ListingLite => ({ id: 'p1', title: '', url: '/cards/x/p1', price: 10, status: 'available', ...l });

describe('year labels', () => {
  it('parses seasons and single years', () => {
    expect(parseYearLabel('2023-24')).toEqual({ start: 2023, end: 2024 });
    expect(parseYearLabel('2023/2024')).toEqual({ start: 2023, end: 2024 });
    expect(parseYearLabel('2021')).toEqual({ start: 2021, end: null });
    expect(parseYearLabel('')).toBeNull();
    expect(formatYearLabel('2023/2024')).toBe('2023-24');
    expect(formatYearLabel(' 1996 ')).toBe('1996');
  });
});

describe('card numbers', () => {
  it('normalises numbers to a comparable key', () => {
    expect(cardNumberKey('#001')).toBe('1');
    expect(cardNumberKey('25/102')).toBe('25');
    expect(cardNumberKey('RC-12')).toBe('rc-12');
    expect(cardNumberKey('TG01')).toBe('tg01');
    expect(cardNumberKey('No. 7')).toBe('7');
  });
  it('reads a number from a listing title', () => {
    expect(numberFromTitle('2023-24 Panini Prizm Victor Wembanyama #136 RC')).toBe('136');
    expect(numberFromTitle('Charizard 4/102 Base Set')).toBe('4');
    expect(numberFromTitle('No number here')).toBe('');
  });
});

describe('candidateMatchesSet', () => {
  it('matches the same set and season', () => {
    expect(candidateMatchesSet(prizm, { title: '2023-24 Panini Prizm Wembanyama #136', year: 2023 })).toBe(true);
    expect(candidateMatchesSet(prizm, { title: 'Wemby', setField: 'Prizm', brand: 'Panini', year: 2024 })).toBe(true);
    // maker is optional
    expect(candidateMatchesSet(prizm, { title: 'Wemby rookie', setField: 'Prizm', year: 2023 })).toBe(true);
  });
  it('rejects another season, another product line, or another set', () => {
    expect(candidateMatchesSet(prizm, { title: '2024-25 Panini Prizm Flagg #1', year: 2024 })).toBe(false);
    expect(candidateMatchesSet(prizm, { title: 'Wemby', setField: 'Prizm Draft Picks', year: 2023 })).toBe(false);
    expect(candidateMatchesSet(prizm, { title: '2023-24 Panini Select Wemby', setField: 'Select', year: 2023 })).toBe(false);
    expect(candidateMatchesSet(prizm, { title: 'Panini Prizm Wemby', year: 2019 })).toBe(false);
  });
  it('a parallel colour in the set field does not break the match', () => {
    expect(candidateMatchesSet(prizm, { title: 'Wemby', setField: 'Prizm Silver', year: 2023 })).toBe(true);
  });
  it('sets without a year match on name only', () => {
    const evs = { year: '', setName: 'Evolving Skies', category: 'pokemon' as const };
    expect(candidateMatchesSet(evs, { title: 'Umbreon VMAX 215/203 Evolving Skies' })).toBe(true);
    expect(candidateMatchesSet(evs, { title: 'Umbreon VMAX Fusion Strike' })).toBe(false);
  });
});

describe('parseChecklistText', () => {
  it('reads common pasted shapes and skips junk', () => {
    const text = [
      'Base Set Checklist',
      '1 LeBron James - Los Angeles Lakers',
      '#2 Stephen Curry, Golden State Warriors',
      '003. Victor Wembanyama RC',
      '4\tChet Holmgren\tThunder',
      '2 Duplicate',
      'RC-12 Some Rookie',
    ].join('\n');
    const r = parseChecklistText(text);
    expect(r.entries.map((e) => e.number)).toEqual(['1', '2', '003', '4', 'RC-12']);
    expect(r.entries[0]).toEqual({ number: '1', name: 'LeBron James', note: 'Los Angeles Lakers' });
    expect(r.entries[1].note).toBe('Golden State Warriors');
    expect(r.entries[2]).toMatchObject({ name: 'Victor Wembanyama', rookie: true });
    expect(r.entries[3]).toMatchObject({ name: 'Chet Holmgren', note: 'Thunder' });
    expect(r.skipped).toBe(1);
    expect(r.duplicates).toBe(1);
  });
  it('skips a CSV header row and respects the max', () => {
    const r = parseChecklistText('number,name,team\n1,A,X\n2,B,Y\n3,C,Z', 2);
    expect(r.entries).toHaveLength(2);
    expect(r.entries[1]).toMatchObject({ number: '2', name: 'B', note: 'Y' });
  });
  it('round-trips through text', () => {
    const r = parseChecklistText('1 LeBron James - Lakers\n2 Wemby RC');
    expect(parseChecklistText(checklistToText(r.entries)).entries).toEqual(r.entries);
  });
});

describe('sanitising', () => {
  it('cleans set input and validates it', () => {
    const s = sanitizeSetInput({ year: '2023/24', setName: '  Panini   Prizm ', category: 'nope' });
    expect(s).toEqual({ year: '2023-24', setName: 'Panini Prizm', category: 'basketball' });
    expect(validateSetInput(s)).toBeNull();
    expect(validateSetInput({ ...s, year: '' })).toMatch(/year/);
    expect(validateSetInput({ ...s, year: '', category: 'pokemon' })).toBeNull();
    expect(validateSetInput({ ...s, setName: 'the cards' })).toMatch(/set name/);
    expect(trackedSetKey(s)).toBe('2023-24-panini-prizm');
    expect(setDisplayName(s)).toBe('2023-24 Panini Prizm Basketball');
  });
  it('drops duplicate and empty entries', () => {
    expect(sanitizeEntries([{ number: '#1', name: 'A' }, { number: '001', name: 'dup' }, { number: '', name: 'x' }, { number: '2' }, 'junk']))
      .toEqual([{ number: '1', name: 'A' }, { number: '2', name: 'Card 2' }]);
  });
});

describe('buildSetRows', () => {
  const listings = [
    listing({ id: 'L1', title: '2023-24 Panini Prizm Victor Wembanyama #136 RC', year: 2023, price: 900, player: 'Victor Wembanyama' }),
    listing({ id: 'L2', title: '2023-24 Panini Prizm Victor Wembanyama #136 Silver', year: 2023, price: 1500 }),
    listing({ id: 'L3', title: '2023-24 Panini Prizm Bilal Coulibaly #285', year: 2023, price: 20, status: 'sold' }),
    listing({ id: 'L4', title: '2023-24 Panini Select Brandon Miller #1', year: 2023, model: 'Select', price: 5 }),
    listing({ id: 'L5', title: '2023-24 Panini Prizm LeBron James #1', year: 2023, price: 12 }),
  ];
  it('community checklist: cards seen on Benched and in the collection, flagged partial', () => {
    const mine = [owned({ id: 'c1', cardNumber: '1', player: 'LeBron James', title: '2023-24 Panini Prizm LeBron James #1' }), owned({ id: 'c2', cardNumber: '', title: 'Prizm no number' }), owned({ id: 'c3', cardNumber: '9', status: 'sold' })];
    const { rows, progress } = buildSetRows(prizm, mine, listings);
    expect(rows.map((r) => r.number)).toEqual(['1', '136', '285']);
    expect(rows[0].owned.map((o) => o.id)).toEqual(['c1']);
    expect(rows[0].forSale.map((f) => f.id)).toEqual(['L5']);
    expect(rows[1].forSale.map((f) => f.id)).toEqual(['L1', 'L2']); // cheapest first
    expect(rows[1].name).toBe('Victor Wembanyama');
    expect(rows[2].forSale).toEqual([]); // sold listing: seen, not for sale
    expect(rows[2].name).toBe('Bilal Coulibaly');
    expect(rows.every((r) => r.community)).toBe(true);
    expect(progress).toEqual({ owned: 1, total: 3, missing: 2, forSaleMissing: 1, pct: 33, partial: true, unnumbered: 1 });
    expect(progressSentence(prizm, progress)).toBe('You own 1/3 of 2023-24 Panini Prizm Basketball (cards known so far)');
  });
  it('a complete checklist ignores cards not on it', () => {
    const set = { ...prizm, checklist: [{ number: '1', name: 'LeBron James' }, { number: '2', name: 'Stephen Curry' }], checklistComplete: true, checklistSource: 'import' as const };
    const { rows, progress } = buildSetRows(set, [owned({ cardNumber: '#001' })], listings);
    expect(rows.map((r) => r.number)).toEqual(['1', '2']);
    expect(rows[1].searchUrl).toBe('/browse?q=' + encodeURIComponent('2023-24 Panini Prizm Stephen Curry #2'));
    expect(progress).toMatchObject({ owned: 1, total: 2, missing: 1, forSaleMissing: 0, pct: 50, partial: false });
    expect(progressSentence(set, progress)).toBe('You own 1/2 of 2023-24 Panini Prizm Basketball');
  });
});

describe('suggestSets', () => {
  it('suggests sets with 2+ cards that are not tracked yet', () => {
    const mine = [
      owned({ id: 'a', set: 'Prizm', year: 2023 }), owned({ id: 'b', set: 'Prizm', year: 2023 }),
      owned({ id: 'c', set: 'Select', year: 2022 }),
      owned({ id: 'd', set: 'Evolving Skies', brand: '', year: 2021, subCategory: 'Pokémon' }), owned({ id: 'e', set: 'Evolving Skies', brand: '', subCategory: 'Pokémon', year: null }),
    ];
    expect(suggestSets(mine, [])).toEqual([
      { year: '2023', setName: 'Panini Prizm', category: 'basketball', count: 2 },
      { year: '', setName: 'Evolving Skies', category: 'pokemon', count: 2 },
    ]);
    expect(suggestSets(mine, [{ year: '2023', setName: 'Panini Prizm' }]).map((s) => s.setName)).toEqual(['Evolving Skies']);
  });
});

describe('pokemon helpers', () => {
  it('filters sets and maps cards', () => {
    const sets = [
      { id: 'swsh7', name: 'Evolving Skies', series: 'Sword & Shield', printedTotal: 203, total: 237, releaseDate: '2021/08/27' },
      { id: 'base1', name: 'Base', series: 'Base', printedTotal: 102, total: 102, releaseDate: '1999/01/09' },
    ];
    expect(filterPokemonSets(sets, 'evolving').map((s) => s.id)).toEqual(['swsh7']);
    expect(filterPokemonSets(sets, '')).toEqual([]);
    expect(pokemonCardsToEntries([{ number: '10', name: 'B', rarity: 'Rare' }, { number: '2', name: 'A' }, { number: 'TG01', name: 'C' }]).map((e) => e.number)).toEqual(['2', '10', 'TG01']);
  });
});
