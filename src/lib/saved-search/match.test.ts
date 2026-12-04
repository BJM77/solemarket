import { describe, it, expect } from 'vitest';
import { matchesSavedSearch, sanitizeCriteria, describeCriteria, criteriaToQueryString } from './match';

const kobe = { title: 'Nike Kobe 6 Protro Grinch', brand: 'Nike', category: 'Sneakers', size: '10', condition: 'New', price: 320, status: 'available' };

describe('saved search matching', () => {
  it('matches on words, brand, size, price', () => {
    expect(matchesSavedSearch(kobe, { q: 'kobe grinch', sizes: ['10', '10.5'], priceRange: [0, 400] })).toBe(true);
    expect(matchesSavedSearch(kobe, { q: 'kobe 5' })).toBe(false);
    expect(matchesSavedSearch(kobe, { sizes: ['9'] })).toBe(false);
    expect(matchesSavedSearch(kobe, { priceRange: [0, 300] })).toBe(false);
    expect(matchesSavedSearch({ ...kobe, status: 'sold' }, {})).toBe(false);
  });
  it('sanitises URL params', () => {
    expect(sanitizeCriteria({ q: ' kobe ', sizes: '10,10.5', priceRange: '100,300', junk: 'x', verifiedOnly: 'true' }))
      .toEqual({ q: 'kobe', sizes: ['10', '10.5'], priceRange: [100, 300], verifiedOnly: true });
  });
  it('describes and serialises', () => {
    const c = { q: 'kobe', sizes: ['10'] };
    expect(describeCriteria(c)).toBe('"kobe" · size 10');
    expect(criteriaToQueryString(c)).toBe('q=kobe&sizes=10');
  });
});

describe('card wants (player, set, year, parallel, grade)', () => {
  const wemby = {
    title: '2023-24 Panini Prizm Victor Wembanyama #136 Silver Prizm RC PSA 10', category: 'Collector Cards',
    price: 450, status: 'available', player: 'Victor Wembanyama',
  };
  it('matches player, set, parallel, year and grade', () => {
    expect(matchesSavedSearch(wemby, { player: 'Wembanyama', setName: 'Prizm', parallel: 'Silver', yearRange: [2023, 2023], gradingCompanies: ['PSA'], grades: ['10'] })).toBe(true);
    expect(matchesSavedSearch(wemby, { player: 'Victor Wembanyama', priceRange: [0, 500] })).toBe(true);
  });
  it('rejects the wrong player, set, parallel, year, grade or price', () => {
    expect(matchesSavedSearch(wemby, { player: 'Scoot Henderson' })).toBe(false);
    expect(matchesSavedSearch(wemby, { setName: 'Select' })).toBe(false);
    expect(matchesSavedSearch(wemby, { parallel: 'Gold' })).toBe(false);
    expect(matchesSavedSearch(wemby, { yearRange: [2024, 2024] })).toBe(false);
    expect(matchesSavedSearch(wemby, { gradingCompanies: ['BGS'] })).toBe(false);
    expect(matchesSavedSearch(wemby, { grades: ['9'] })).toBe(false);
    expect(matchesSavedSearch(wemby, { gradingCompanies: ['RAW'] })).toBe(false);
    expect(matchesSavedSearch(wemby, { priceRange: [0, 400] })).toBe(false);
  });
  it('uses listing fields when the title lacks them, and treats ungraded as raw', () => {
    const raw = { title: 'Prizm Silver Wemby rookie', year: 2023, category: 'Trading Cards', status: 'available', price: 80 };
    expect(matchesSavedSearch(raw, { yearRange: [2023, 2023], gradingCompanies: ['RAW'], category: 'Collector Cards' })).toBe(true);
    expect(matchesSavedSearch({ ...raw, gradingCompany: 'BGS', grade: '9.5' }, { gradingCompanies: ['BGS'], grades: ['9.5'] })).toBe(true);
    expect(matchesSavedSearch(raw, { grades: ['10'] })).toBe(false);
  });
  it('sanitises want params (max price, year, grading)', () => {
    expect(sanitizeCriteria({ player: ' Victor Wembanyama ', setName: 'Prizm', parallel: 'Silver', year: '2023', gradingCompanies: ['psa', 'fake'], grades: ['10', '11', 'x'], maxPrice: 500, category: 'Collector Cards' }))
      .toEqual({ player: 'Victor Wembanyama', setName: 'Prizm', parallel: 'Silver', yearRange: [2023, 2023], gradingCompanies: ['PSA'], grades: ['10'], priceRange: [0, 500], category: 'Collector Cards' });
    expect(sanitizeCriteria({ yearRange: '2024,2020' })).toEqual({ yearRange: [2020, 2024] });
    expect(sanitizeCriteria({ maxPrice: '-5' })).toEqual({});
  });
  it('describes and links a want to browse', () => {
    const c = { player: 'Victor Wembanyama', yearRange: [2023, 2023] as [number, number], setName: 'Prizm', parallel: 'Silver', gradingCompanies: ['PSA'], grades: ['10'], priceRange: [0, 500] as [number, number] };
    expect(describeCriteria(c)).toBe('Victor Wembanyama · 2023 · Prizm · Silver · PSA 10 · under $500');
    expect(criteriaToQueryString(c)).toBe('q=Prizm+Silver&player=Victor+Wembanyama&yearRange=2023%2C2023&gradingCompanies=PSA&grades=10&priceRange=0%2C500');
  });
});
