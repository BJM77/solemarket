import { describe, expect, it } from 'vitest';
import { SEO_TOPICS } from '@/config/seo-topics';
import { STOREFRONTS } from '@/config/storefronts';
import {
  META_DESCRIPTION_MAX,
  META_DESCRIPTION_MIN,
  brandLandingDescription,
  browseAllDescription,
  browseCardsDescription,
  browseCoinsDescription,
  browsePokemonDescription,
  browseShoesDescription,
  clubListingDescription,
  sectionArchiveDescription,
  sellerProfileDescription,
  shopFallbackDescription,
  subcategoryLandingDescription,
  wtbListingDescription,
} from './page-descriptions';

function assertRange(desc: string) {
  expect(desc.length).toBeGreaterThanOrEqual(META_DESCRIPTION_MIN);
  expect(desc.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
}

describe('public page meta descriptions', () => {
  it('keeps browse, landing and profile templates in the 120–160 range', () => {
    const samples = [
      browseCardsDescription(),
      browseCardsDescription('Chet Holmgren'),
      browseCardsDescription('Chet Holmgren', 'Rookies'),
      browseCardsDescription('x', 'Y'),
      browseShoesDescription(),
      browseShoesDescription('Kobe 6'),
      browseShoesDescription('Kobe 6', 'Sneakers'),
      browseAllDescription(),
      browseAllDescription('Jordan'),
      browsePokemonDescription(),
      browsePokemonDescription('Charizard'),
      browseCoinsDescription(),
      browseCoinsDescription('1930 Penny'),
      browseCoinsDescription('', 'All Rare Coins'),
      subcategoryLandingDescription('Chet Holmgren', 'cards'),
      subcategoryLandingDescription('Kobe', 'shoes'),
      brandLandingDescription('Nike'),
      brandLandingDescription('Panini'),
      sectionArchiveDescription('Basketball Cards', 2, 5),
      sellerProfileDescription('Courtside Cards', 5),
      sellerProfileDescription('Benched seller', 0),
      shopFallbackDescription('Courtside Cards'),
      clubListingDescription('Perth Wildcats'),
      wtbListingDescription({ title: 'PSA 10 Wembanyama', maxPrice: 400, desiredCondition: 'near-mint', location: 'Perth', category: 'Collector Cards' }),
    ];
    for (const desc of samples) assertRange(desc);
  });

  it('stays unique across the main hubs and does not invent grading or payment facts', () => {
    const hubs = [
      browseCardsDescription(),
      browseShoesDescription(),
      browseAllDescription(),
      browsePokemonDescription(),
      browseCoinsDescription(),
    ];
    expect(new Set(hubs).size).toBe(hubs.length);
    for (const desc of hubs) {
      expect(desc).toMatch(/PayID/);
      expect(desc).not.toMatch(/Stripe|escrow|we authenticate|verified authentic/i);
    }
  });

  it('builds a WTB description from the request, and uses a long custom text when provided', () => {
    const built = wtbListingDescription({
      title: 'Kobe 6 Protro Grinch',
      maxPrice: 450,
      desiredCondition: 'new',
      location: 'Perth',
      category: 'Sneakers',
    });
    expect(built).toContain('Kobe 6 Protro Grinch');
    expect(built).toContain('$450 AUD');
    expect(built).toContain('Perth');
    expect(built).toContain('PayID');
    assertRange(built);

    const custom = 'Looking for a US 11 Nike Kobe 6 Protro Reverse Grinch in good condition for a Perth pickup, preferably with the box. Happy to pay by PayID after I inspect the pair.';
    const used = wtbListingDescription({ title: 'Kobe', description: custom });
    expect(used.startsWith('Looking for a US 11')).toBe(true);
    assertRange(used);
  });
});

describe('configured public SEO descriptions', () => {
  it('keeps topic landing descriptions in the 120–160 range', () => {
    for (const topic of SEO_TOPICS) {
      expect(topic.description.length, topic.slug).toBeGreaterThanOrEqual(META_DESCRIPTION_MIN);
      expect(topic.description.length, topic.slug).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
    }
  });

  it('keeps storefront default descriptions in the 120–160 range', () => {
    for (const sf of Object.values(STOREFRONTS)) {
      expect(sf.seo.description.length, sf.id).toBeGreaterThanOrEqual(META_DESCRIPTION_MIN);
      expect(sf.seo.description.length, sf.id).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
    }
  });
});
