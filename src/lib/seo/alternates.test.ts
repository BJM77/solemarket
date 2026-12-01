import { describe, expect, it } from 'vitest';
import { canonicalUrl, pageAlternates } from './alternates';

describe('pageAlternates', () => {
  it('emits an absolute canonical and en-AU / x-default hreflang', () => {
    expect(pageAlternates('/cards')).toEqual({
      canonical: 'https://benched.au/cards',
      languages: {
        'en-AU': 'https://benched.au/cards',
        'x-default': 'https://benched.au/cards',
      },
    });
  });

  it('maps the homepage to the apex with no trailing slash', () => {
    expect(canonicalUrl('/')).toBe('https://benched.au');
    expect(canonicalUrl('https://benched.au/')).toBe('https://benched.au');
  });

  it('keeps an already-absolute listing URL', () => {
    const url = 'https://benched.au/cards/chet-holmgren/1g4t6fGe7JD1UE0TmsM3';
    expect(pageAlternates(url).canonical).toBe(url);
    expect(pageAlternates(url).languages?.['en-AU']).toBe(url);
  });
});
