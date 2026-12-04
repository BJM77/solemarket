import { describe, it, expect } from 'vitest';
import { buildWantParams, wantName, type WantForm } from './form';
import { sanitizeCriteria } from '@/lib/saved-search/match';

const f = (extra: Partial<WantForm> = {}): WantForm => ({ player: '', year: '', setName: '', parallel: '', grading: 'any', grade: 'any', category: 'any', maxPrice: '', q: '', ...extra });

describe('want form', () => {
  it('needs something to look for', () => {
    expect(buildWantParams(f())).toBeNull();
    expect(buildWantParams(f({ year: '2023', maxPrice: '50' }))).toBeNull();
  });
  it('builds params that sanitise into criteria', () => {
    const params = buildWantParams(f({ player: 'Victor Wembanyama', year: '2023', setName: 'Prizm', parallel: 'Silver', grading: 'PSA', grade: '10', category: 'Collector Cards', maxPrice: '500' }))!;
    expect(sanitizeCriteria(params)).toEqual({ player: 'Victor Wembanyama', setName: 'Prizm', parallel: 'Silver', yearRange: [2023, 2023], gradingCompanies: ['PSA'], grades: ['10'], category: 'Collector Cards', priceRange: [0, 500] });
  });
  it('drops the grade for raw cards', () => {
    expect(buildWantParams(f({ player: 'Castle', grading: 'RAW', grade: '10' }))).toEqual({ player: 'Castle', gradingCompanies: ['RAW'] });
  });
  it('names the want', () => {
    expect(wantName(f({ player: 'Victor Wembanyama', year: '2023', setName: 'Prizm', grading: 'PSA', grade: '10', maxPrice: '500' }))).toBe('2023 Victor Wembanyama Prizm PSA 10 under $500');
    expect(wantName(f({ q: 'charizard', grading: 'RAW' }))).toBe('charizard raw');
  });
});
