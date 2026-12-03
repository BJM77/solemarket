import { describe, expect, it } from 'vitest';
import { buildMerchantFeedXml, buildMerchantItem, escapeXml, googleCategoryFor, includeInMerchantFeed } from './google-merchant-feed';

const now = new Date('2026-12-04T00:00:00Z');
const card: any = {
  title: 'Chet Holmgren 2022 Panini Prizm Rookie #1',
  category: 'Collector Cards',
  subCategory: 'Basketball',
  status: 'available',
  isDraft: false,
  price: 40,
  condition: 'Near Mint',
  brand: 'Panini Prizm',
  description: 'Clean <b>card</b> & sharp corners.',
  imageUrls: ['https://img.test/1.jpg', 'https://img.test/2.jpg', 'https://img.test/3.jpg'],
};
const shoe: any = {
  title: 'Kobe 6 Protro Reverse Grinch',
  category: 'Sneakers',
  status: 'available',
  isDraft: false,
  price: 200,
  condition: 'New with box',
  brand: 'Nike',
  size: '11',
  colorway: 'Green',
  styleCode: 'FV4921-300',
  imageUrls: ['https://img.test/s.jpg'],
};

describe('includeInMerchantFeed', () => {
  it('accepts a live priced listing with a photo', () => {
    expect(includeInMerchantFeed(card, now)).toBe(true);
  });
  it.each([
    ['sold', { status: 'sold' }],
    ['draft', { isDraft: true }],
    ['$0', { price: 0 }],
    ['no price', { price: undefined }],
    ['no images', { imageUrls: [] }],
    ['non-url image', { imageUrls: ['data:image/png;base64,xx'] }],
    ['out of stock', { quantity: 0 }],
    ['private', { isPrivate: true }],
    ['in a collection', { inCollection: true }],
    ['wanted listing', { isReverseBidding: true }],
  ])('rejects %s', (_n, patch) => {
    expect(includeInMerchantFeed({ ...card, ...patch }, now)).toBe(false);
  });
});

describe('buildMerchantItem', () => {
  const it1 = buildMerchantItem('c1', card, { freightCharge: 12, freeShippingThreshold: 150 }, now);

  it('maps the Merchant Center fields', () => {
    expect(it1).toMatchObject({
      id: 'c1',
      price: '40.00 AUD',
      availability: 'in_stock',
      condition: 'used',
      brand: 'Panini',
      googleProductCategory: '6997',
      imageLink: 'https://img.test/1.jpg',
      additionalImageLinks: ['https://img.test/2.jpg', 'https://img.test/3.jpg'],
      shippingPrice: '12.00 AUD',
    });
    expect(it1.link).toBe('https://benched.au/cards/chet-holmgren-2022-panini-prizm-rookie-1/c1');
    expect(it1.description).toBe('Clean card & sharp corners.');
  });

  it('shoes: new condition, shoe category, free shipping over the threshold is 0', () => {
    const s = buildMerchantItem('s1', shoe, { freightCharge: 12, freeShippingThreshold: 150 }, now);
    expect(s).toMatchObject({ condition: 'new', googleProductCategory: '187', size: '11', color: 'Green', mpn: 'FV4921-300', shippingPrice: '0.00 AUD' });
  });

  it('leaves the brand out when the maker is unknown instead of using "Benched"', () => {
    const x = buildMerchantItem('x', { ...card, brand: undefined, title: 'Trading Card' }, undefined, now);
    expect(x.brand).toBeNull();
  });

  it('truncates long titles and picks coin and bullion categories', () => {
    expect(buildMerchantItem('t', { ...card, title: 'A'.repeat(300) }, undefined, now).title.length).toBeLessThanOrEqual(150);
    expect(googleCategoryFor({ category: 'Coins', subCategory: 'Gold Coins' })).toBe('543606');
    expect(googleCategoryFor({ category: 'Bullion', subCategory: 'Gold Bullion' })).toBe('7565');
  });
});

describe('buildMerchantFeedXml', () => {
  const { xml, count } = buildMerchantFeedXml(
    [
      { id: 'c1', data: card },
      { id: 's1', data: shoe },
      { id: 'gone', data: { ...card, status: 'sold' } },
      { id: 'free', data: { ...card, price: 0 } },
      { id: 'noimg', data: { ...card, imageUrls: [] } },
      { id: 'amp', data: { ...card, title: 'Tom & Jerry <Rookie> "1"' } },
    ],
    { shipping: { freightCharge: 12, freeShippingThreshold: 150 }, now }
  );

  it('is an RSS 2.0 g: feed with only the buyable listings', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
    expect(count).toBe(3);
    expect(xml).toContain('<g:id>c1</g:id>');
    expect(xml).toContain('<g:id>s1</g:id>');
    for (const id of ['gone', 'free', 'noimg']) expect(xml).not.toContain(`<g:id>${id}</g:id>`);
  });

  it('has one additional_image_link per extra photo, shipping and price in AUD', () => {
    // c1 and the escaping fixture each have 2 extra photos; the shoe has none.
    expect(xml.match(/<g:additional_image_link>/g)).toHaveLength(4);
    expect(xml).toContain('<g:price>40.00 AUD</g:price>');
    expect(xml).toContain('<g:country>AU</g:country>');
    expect(xml).toContain('<g:max_handling_time>3</g:max_handling_time>');
  });

  it('escapes markup characters so the XML stays well-formed', () => {
    expect(xml).toContain('Tom &amp; Jerry &lt;Rookie&gt; &quot;1&quot;');
    expect(escapeXml('a\u0000b<&>')).toBe('ab&lt;&amp;&gt;');
    const opens = (xml.match(/<item>/g) || []).length;
    expect(opens).toBe((xml.match(/<\/item>/g) || []).length);
  });

  it('states there is no GTIN when there is no mpn', () => {
    expect(xml).toContain('<g:identifier_exists>no</g:identifier_exists>');
  });
});
