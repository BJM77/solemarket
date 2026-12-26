import { describe, expect, it } from 'vitest';
import {
  buildOfferShippingDetails,
  buildProductJsonLd,
  buildReturnPolicy,
  buildReviewJsonLd,
  currentListingPrice,
  jsonLdString,
  offerValidUntil,
  reviewerDisplayName,
  toDateLoose,
} from './product-jsonld';

const base: any = {
  id: 'abc123',
  title: 'Chet Holmgren 2022 Panini Prizm Rookie #1',
  category: 'Collector Cards',
  status: 'available',
  price: 40,
  condition: 'Near Mint',
  imageUrls: ['https://img.test/1.jpg', 'https://img.test/2.jpg'],
  brand: 'Panini',
  year: 2022,
};
const now = new Date('2026-12-04T00:00:00Z');

describe('buildProductJsonLd', () => {
  const ld: any = buildProductJsonLd({ product: base, shipping: { freightCharge: 12, freeShippingThreshold: 150 }, now });

  it('is a Product with identifiers, images and brand', () => {
    expect(ld['@type']).toBe('Product');
    expect(ld.sku).toBe('abc123');
    expect(ld.productID).toBe('abc123');
    expect(ld.image).toEqual(base.imageUrls);
    expect(ld.brand).toEqual({ '@type': 'Brand', name: 'Panini' });
    expect(ld.url).toBe('https://benched.au/cards/chet-holmgren-2022-panini-prizm-rookie-1/abc123');
  });

  it('has an AUD InStock Offer with condition and the canonical url', () => {
    expect(ld.offers).toMatchObject({
      '@type': 'Offer',
      priceCurrency: 'AUD',
      price: 40,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/UsedCondition',
      url: ld.url,
    });
  });

  it('uses the url it is given (coins and Pokémon listings are on their own hosts)', () => {
    const l: any = buildProductJsonLd({ product: base, url: 'https://pokemon.benched.au/cards/x/abc123', now });
    expect(l.url).toBe('https://pokemon.benched.au/cards/x/abc123');
    expect(l.offers.url).toBe('https://pokemon.benched.au/cards/x/abc123');
  });

  it('marks a sold listing SoldOut and an empty one OutOfStock', () => {
    expect((buildProductJsonLd({ product: { ...base, status: 'sold' }, now }) as any).offers.availability).toBe('https://schema.org/SoldOut');
    expect((buildProductJsonLd({ product: { ...base, quantity: 0 }, now }) as any).offers.availability).toBe('https://schema.org/OutOfStock');
  });

  it('has no Offer for a $0 listing and omits image when there are none', () => {
    const l: any = buildProductJsonLd({ product: { ...base, price: 0, imageUrls: [] }, now });
    expect(l).not.toHaveProperty('offers');
    expect(l).not.toHaveProperty('image');
  });

  it('only sets itemCondition from a known condition', () => {
    expect((buildProductJsonLd({ product: { ...base, condition: undefined }, now }) as any).offers).not.toHaveProperty('itemCondition');
    expect((buildProductJsonLd({ product: { ...base, condition: 'New with box' }, now }) as any).offers.itemCondition).toBe('https://schema.org/NewCondition');
  });

  it('includes seller only when one is known', () => {
    expect(ld.offers).not.toHaveProperty('seller');
    const seller = { '@type': 'Person' as const, name: 'Sam', url: 'https://benched.au/seller/u1' };
    expect((buildProductJsonLd({ product: base, seller, now }) as any).offers.seller).toEqual(seller);
  });

  it('never invents ratings: no aggregateRating or review without real reviews', () => {
    expect(ld).not.toHaveProperty('aggregateRating');
    expect(ld).not.toHaveProperty('review');
    expect(buildProductJsonLd({ product: base, reviews: [], now })).not.toHaveProperty('aggregateRating');
  });

  it('adds aggregateRating and review from real reviews', () => {
    const l: any = buildProductJsonLd({
      product: base,
      reviews: [
        { rating: 5, comment: 'Great card', buyerName: 'Jamie Lee Smith', createdAt: '2026-11-01T00:00:00Z' },
        { rating: 4, buyerName: 'Ash' },
      ],
      now,
    });
    expect(l.aggregateRating).toMatchObject({ '@type': 'AggregateRating', ratingValue: 4.5, reviewCount: 2, bestRating: 5, worstRating: 1 });
    expect(l.review).toHaveLength(2);
    expect(l.review[0].author.name).toBe('Jamie S.');
    expect(l.review[0].datePublished).toBe('2026-11-01');
    expect(l.review[0].reviewBody).toBe('Great card');
    expect(l.review[1]).not.toHaveProperty('reviewBody');
  });

  it('survives JSON round-trip and escapes < so text cannot close the script tag', () => {
    const s = jsonLdString(buildProductJsonLd({ product: { ...base, title: 'a </script><b>x' }, now }));
    expect(s).not.toContain('</script>');
    expect(JSON.parse(s).name).toBe('a </script><b>x');
  });
});

describe('shipping and returns come from what the site really does', () => {
  it('charges the flat freight under the threshold and nothing at or above it', () => {
    const s = { freightCharge: 12, freeShippingThreshold: 150 };
    expect((buildOfferShippingDetails(40, s) as any).shippingRate).toEqual({ '@type': 'MonetaryAmount', value: 12, currency: 'AUD' });
    expect((buildOfferShippingDetails(150, s) as any).shippingRate.value).toBe(0);
  });

  it('ships to Australia with a 0-3 business day handling time and no invented transit time', () => {
    const d: any = buildOfferShippingDetails(40);
    expect(d.shippingDestination).toEqual({ '@type': 'DefinedRegion', addressCountry: 'AU' });
    expect(d.deliveryTime.handlingTime).toMatchObject({ minValue: 0, maxValue: 3, unitCode: 'DAY' });
    expect(d.deliveryTime).not.toHaveProperty('transitTime');
  });

  it('uses "returns not permitted" and links the terms, with no made-up return window', () => {
    const r: any = buildReturnPolicy();
    expect(r.returnPolicyCategory).toBe('https://schema.org/MerchantReturnNotPermitted');
    expect(r.merchantReturnLink).toBe('https://benched.au/returns');
    expect(r).not.toHaveProperty('merchantReturnDays');
    expect((buildProductJsonLd({ product: base }) as any).offers.hasMerchantReturnPolicy).toEqual(r);
  });
});

describe('prices and dates', () => {
  it('drops a price-drop auction over time, like the checkout', () => {
    // calculateDutchAuctionPrice reads the real clock, so anchor the start to it.
    const start = new Date(Date.now() - 5.5 * 3600_000);
    const p = { ...base, price: 100, isDutchAuction: true, dutchAuctionDropAmount: 10, dutchAuctionIntervalHours: 1, dutchAuctionFloorPrice: 70, dutchAuctionStartTime: start };
    expect(currentListingPrice(p, now)).toBe(70);
    expect(currentListingPrice({ ...p, dutchAuctionFloorPrice: 20 }, now)).toBe(50);
    expect(currentListingPrice(base, now)).toBe(40);
  });

  it('only gives priceValidUntil for a live timed auction', () => {
    expect(offerValidUntil(base, now)).toBeUndefined();
    const future = { seconds: Math.floor(new Date('2026-12-10T10:00:00Z').getTime() / 1000), nanoseconds: 0 };
    expect(offerValidUntil({ ...base, isAuction: true, auctionEndTime: future }, now)).toBe('2026-12-10');
    expect(offerValidUntil({ ...base, isAuction: true, auctionEndTime: { seconds: 1000, nanoseconds: 0 } }, now)).toBeUndefined();
    expect(offerValidUntil({ ...base, isAuction: true, isUntimed: true, auctionEndTime: future }, now)).toBeUndefined();
  });

  it('reads timestamps in every shape and rejects junk', () => {
    expect(toDateLoose({ seconds: 10 })?.getTime()).toBe(10_000);
    expect(toDateLoose({ _seconds: 10 })?.getTime()).toBe(10_000);
    expect(toDateLoose('2026-01-01T00:00:00Z')?.getUTCFullYear()).toBe(2026);
    expect(toDateLoose('nope')).toBeNull();
    expect(toDateLoose(undefined)).toBeNull();
  });

  it('shortens reviewer names and ignores out-of-range ratings', () => {
    expect(reviewerDisplayName('')).toBe('Verified buyer');
    expect(reviewerDisplayName('Cher')).toBe('Cher');
    expect(buildReviewJsonLd([{ rating: 0 }, { rating: 9 }])).toEqual({});
  });
});
