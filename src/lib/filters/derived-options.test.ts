import { describe, expect, it } from 'vitest';
import {
  bestOptionLabel,
  cleanOptionValue,
  deriveExtraOptions,
  mergeOptions,
  optionKey,
  titleCaseOption,
} from './derived-options';

describe('cleanOptionValue', () => {
  it('trims and collapses spacing', () => {
    expect(cleanOptionValue('  New   Balance ')).toBe('New Balance');
    expect(optionKey(' NEW  balance')).toBe('new balance');
  });

  it('drops empty, junk and over-long values', () => {
    for (const junk of ['', '   ', 'Other', 'other', 'N/A', 'n/a', 'NA', 'none', 'Unknown', '-', '???', null, undefined]) {
      expect(cleanOptionValue(junk as any)).toBe('');
    }
    expect(cleanOptionValue('x'.repeat(41))).toBe('');
    expect(cleanOptionValue('x'.repeat(40))).toBe('x'.repeat(40));
    expect(cleanOptionValue(9)).toBe('9');
  });
});

describe('labels', () => {
  it('title-cases lower or upper case spellings, keeping short acronyms', () => {
    expect(titleCaseOption('new balance')).toBe('New Balance');
    expect(titleCaseOption('NEW BALANCE')).toBe('New Balance');
    expect(titleCaseOption('on running')).toBe('On Running');
    expect(titleCaseOption('gel-kayano 14')).toBe('Gel-Kayano 14');
    expect(titleCaseOption('HGA')).toBe('HGA');
  });

  it('prefers the most used mixed-case spelling', () => {
    expect(bestOptionLabel(new Map([['nike', 5], ['Nike', 1], ['NIKE', 3]]))).toBe('Nike');
    expect(bestOptionLabel(new Map([['saucony', 2], ['SAUCONY', 1]]))).toBe('Saucony');
    expect(bestOptionLabel(new Map([['DeMar DeRozan', 1], ['demar derozan', 4]]))).toBe('DeMar DeRozan');
  });
});

describe('deriveExtraOptions', () => {
  it('collapses spellings into one tidy option and skips curated values', () => {
    const out = deriveExtraOptions({
      values: ['nike', 'Nike ', 'NIKE', 'saucony', 'Saucony', 'On Running', 'other', '', undefined, 'jordan'],
      curated: ['Jordan'],
    });
    expect(out).toEqual(['Nike', 'On Running', 'Saucony']);
  });

  it('sorts alphabetically and keeps the most-listed values when capped', () => {
    const values = ['Zeta', 'Zeta', 'Zeta', 'Alpha', 'Mid', 'Mid', 'Beta'];
    expect(deriveExtraOptions({ values })).toEqual(['Alpha', 'Beta', 'Mid', 'Zeta']);
    expect(deriveExtraOptions({ values, limit: 2 })).toEqual(['Mid', 'Zeta']);
  });

  it('applies the accept rule and a custom label', () => {
    expect(deriveExtraOptions({ values: ['tag', 'Tag', 'beckett'], label: (v) => (v.length <= 5 ? v.toUpperCase() : v) }))
      .toEqual(['Beckett', 'TAG']);
    expect(deriveExtraOptions({ values: ['Nike', 'Gel-Kayano 14'], accept: (v) => v !== 'Nike' })).toEqual(['Gel-Kayano 14']);
  });
});

describe('mergeOptions', () => {
  it('keeps curated order and labels, then appends new extras', () => {
    expect(mergeOptions(['Jordan', 'Nike', 'Other'], ['nike', 'Saucony', 'Asics'])).toEqual(['Jordan', 'Nike', 'Other', 'Saucony', 'Asics']);
    expect(mergeOptions(['Jordan'], null)).toEqual(['Jordan']);
  });
});
