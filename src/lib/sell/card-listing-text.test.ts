import { describe, it, expect } from 'vitest';
import { autoFillValue, buildCardDescription, buildCardTitle, gradeLabel, missingCardBasics } from './card-listing-text';

describe('buildCardTitle', () => {
  it('builds year, set, player, number, parallel and grade in order', () => {
    expect(buildCardTitle({ year: 2023, brand: 'Panini Prizm', player: 'Victor Wembanyama', cardNumber: '136', parallel: 'Silver', gradingCompany: 'PSA', grade: '10' }))
      .toBe('2023 Panini Prizm Victor Wembanyama #136 Silver PSA 10');
  });

  it('leaves out anything the seller did not enter and never adds a grade to a raw card', () => {
    expect(buildCardTitle({ year: 2024, brand: 'Panini Donruss', player: 'Tyler Herro', gradingCompany: 'Raw', grade: '9' }))
      .toBe('2024 Panini Donruss Tyler Herro');
    expect(buildCardTitle({ year: '', brand: '', player: 'Chet Holmgren' })).toBe('Chet Holmgren');
  });

  it('does not double a hash or repeat words already in the set', () => {
    expect(buildCardTitle({ year: 2023, brand: 'Panini Phoenix', player: 'Victor Wembanyama', cardNumber: '#13', parallel: 'Phoenix' }))
      .toBe('2023 Panini Phoenix Victor Wembanyama #13');
  });

  it('keeps a player whose name is inside another word', () => {
    expect(buildCardTitle({ year: 2022, brand: 'Panini Mosaic', player: 'Ant' })).toBe('2022 Panini Mosaic Ant');
  });

  it('returns empty until there is a player or a year and set', () => {
    expect(buildCardTitle({ year: 2023 })).toBe('');
    expect(buildCardTitle({ brand: 'Topps Chrome' })).toBe('');
    expect(buildCardTitle({ year: 2023, brand: 'Topps Chrome' })).toBe('2023 Topps Chrome');
  });
});

describe('buildCardDescription', () => {
  it('lists only the entered details', () => {
    const d = buildCardDescription({ year: 2023, brand: 'Panini Prizm', player: 'Victor Wembanyama', cardNumber: '136', gradingCompany: 'PSA', grade: '10', certNumber: '12345678' });
    expect(d).toBe([
      '2023 Panini Prizm Victor Wembanyama #136 PSA 10.',
      '• Player: Victor Wembanyama',
      '• Year: 2023',
      '• Set: Panini Prizm',
      '• Card number: #136',
      '• Graded: PSA 10 (cert 12345678)',
    ].join('\n'));
    expect(d).not.toMatch(/parallel/i);
  });

  it('describes a raw card by its condition', () => {
    expect(buildCardDescription({ year: 2024, brand: 'Panini Prizm', player: 'LeBron James', condition: 'Near Mint', gradingCompany: 'Raw' }))
      .toContain('• Condition: Near Mint (raw, ungraded)');
  });

  it('returns empty when there is too little to say', () => {
    expect(buildCardDescription({ player: 'Chet Holmgren' })).toBe('');
  });
});

describe('autoFillValue', () => {
  it('fills an empty field or one still holding the last generated text', () => {
    expect(autoFillValue('', '', '2023 Panini Prizm')).toBe('2023 Panini Prizm');
    expect(autoFillValue('2023 Panini', '2023 Panini', '2023 Panini Prizm')).toBe('2023 Panini Prizm');
  });
  it('never overwrites what the seller typed', () => {
    expect(autoFillValue('My own title', '2023 Panini', '2023 Panini Prizm')).toBeNull();
  });
  it('does nothing when there is nothing new', () => {
    expect(autoFillValue('2023 Panini Prizm', '2023 Panini Prizm', '2023 Panini Prizm')).toBeNull();
    expect(autoFillValue('', '', '')).toBeNull();
  });
});

describe('gradeLabel and missingCardBasics', () => {
  it('labels graded cards only', () => {
    expect(gradeLabel({ gradingCompany: 'BGS', grade: '9.5' })).toBe('BGS 9.5');
    expect(gradeLabel({ gradingCompany: 'PSA', grade: '' })).toBe('');
    expect(gradeLabel({ gradingCompany: 'Raw', grade: '10' })).toBe('');
  });
  it('requires a real year and a set', () => {
    expect(missingCardBasics({ year: 2023, brand: 'Panini Prizm' })).toEqual([]);
    expect(missingCardBasics({ year: '', brand: '' })).toEqual(['year', 'brand']);
    expect(missingCardBasics({ year: 1800, brand: 'Topps' })).toEqual(['year']);
  });
});
