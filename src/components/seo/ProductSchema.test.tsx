import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ProductSchema from './ProductSchema';

function schemaOf(product: Record<string, unknown>) {
  const { container } = render(<ProductSchema product={{ id: 'abc', title: 'Colin Sexton', category: 'Collector Cards', status: 'available', imageUrls: [], ...product } as any} />);
  return JSON.parse(container.querySelector('script[type="application/ld+json"]')!.innerHTML);
}

describe('ProductSchema', () => {
  it('has an InStock Offer for a priced live listing', () => {
    const ld = schemaOf({ price: 3, brand: 'Panini' });
    expect(ld.offers['@type']).toBe('Offer');
    expect(ld.offers.price).toBe(3);
    expect(ld.offers.availability).toBe('https://schema.org/InStock');
  });

  it('outputs no Offer for a $0 listing', () => {
    const ld = schemaOf({ price: 0, brand: 'Panini' });
    expect(ld).not.toHaveProperty('offers');
    expect(ld.name).toBe('Colin Sexton');
  });

  it('does not output shipping or returns that the site does not offer', () => {
    const ld = schemaOf({ price: 40 });
    expect(ld.offers.shippingDetails.shippingRate.value).toBe(12);
    expect(ld.offers.hasMerchantReturnPolicy.returnPolicyCategory).toBe('https://schema.org/MerchantReturnNotPermitted');
    expect(ld.offers).not.toHaveProperty('priceValidUntil');
    expect(ld).not.toHaveProperty('aggregateRating');
  });

  it('omits brand when the maker is unknown and trims the model', () => {
    const ld = schemaOf({ price: 25, title: 'Trading Card', model: 'Panini ' });
    expect(ld.brand).toEqual({ '@type': 'Brand', name: 'Panini' });
    expect(ld.model).toBe('Panini');
    expect(schemaOf({ price: 25, title: 'Tari Eason' })).not.toHaveProperty('brand');
  });
});
