import { describe, it, expect } from 'vitest';
import { cleanSectionHref, TOPIC_LINKS } from './clean-links';
import { SEO_TOPICS } from '@/config/seo-topics';

describe('cleanSectionHref', () => {
  it.each([
    ['/shoes?subCategory=Jordan&brand=Jordan', '/brand/jordan'],
    ['/browse?category=Sneakers&search=jordan', '/brand/jordan'],
    ['/browse?category=Sneakers&search=new+balance', '/brand/new-balance'],
    ['/shoes?subCategory=Nike&brand=Nike', '/brand/nike'],
    ['/browse?category=Sneakers&search=kobe', '/shoes/kobe'],
    ['/browse?category=Sneakers&search=lebron', '/shoes/lebron'],
    ['/shoes?subCategory=Kobe&brand=Kobe', '/shoes/kobe'],
    ['/cards?q=Panini', '/brand/panini'],
    ['/cards?q=Wembanyama', '/cards/victor-wembanyama-rookie'],
  ])('%s -> %s', (input, expected) => expect(cleanSectionHref(input)).toBe(expected));

  it.each([
    '/cards?q=Jordan', // Jordan cards are Michael Jordan, not the shoe brand page
    '/cards?priceRange=0-50',
    '/cards?subCategory=Signed',
    '/shoes?subCategory=Reebok&brand=Reebok', // no curated brand page
    '/browse?sort=newest',
    '/shoes?brand=Nike&size=10',
    '/brand/jordan',
    '/shoes',
    'https://example.com/shoes?brand=Nike',
  ])('leaves %s alone', (href) => expect(cleanSectionHref(href)).toBe(href));

  it('only links to topic pages that exist', () => {
    for (const [section, map] of Object.entries(TOPIC_LINKS)) {
      for (const [term, slug] of Object.entries(map)) {
        const topic = SEO_TOPICS.find((t) => t.slug === slug);
        expect(topic, slug).toBeDefined();
        expect(topic!.searchQuery.toLowerCase()).toBe(term);
        expect(topic!.category).toBe(section === 'cards' ? 'Collector Cards' : 'Sneakers');
      }
    }
  });
});
