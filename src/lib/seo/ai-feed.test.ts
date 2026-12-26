import { describe, expect, it } from 'vitest';
import { buildAiFeedItem, feedSellerName, includeInAiFeed, MARKETPLACE_DESCRIPTION, MARKETPLACE_SECTIONS } from './ai-feed';

const card = {
  title: 'Chet Holmgren',
  category: 'Collector Cards',
  brand: 'Panini',
  model: 'Panini NBA Hoops',
  condition: 'Near Mint',
  price: 10,
  status: 'available',
  isDraft: false,
  sellerId: 'u1',
  sellerName: 'Unknown Seller',
  imageUrls: ['https://example.com/a.jpg'],
};

describe('AI feed items', () => {
  it('uses the seller record for name and verified flag', () => {
    const item = buildAiFeedItem('abc', card, { storeName: 'Hoops Vault', displayName: 'Ben', isVerified: true });
    expect(item.seller_name).toBe('Hoops Vault');
    expect(item.seller_verified).toBe(true);
    expect(item.product_url).toBe('https://benched.au/cards/chet-holmgren/abc');
    expect(item.section).toBe('Basketball Cards');
    expect(item.brand).toBe('Panini');
  });

  it('omits seller fields instead of saying "Unknown Seller"', () => {
    const item = buildAiFeedItem('abc', card, null);
    expect(item).not.toHaveProperty('seller_name');
    expect(item).not.toHaveProperty('seller_verified');
    expect(JSON.stringify(item)).not.toContain('Unknown Seller');
    expect(feedSellerName({ displayName: 'User' }, 'Admin')).toBeNull();
    expect(feedSellerName(null, 'Jess Cards')).toBe('Jess Cards');
  });

  it('excludes Pokémon and coin listings from the main AI feed', () => {
    const pokemon = { ...card, title: '2016 Pokémon XY Evolutions Pikachu #35', brand: 'Pokémon', model: '' };
    const coin = { title: '1930 Australian Penny', category: 'Coins', price: 500, status: 'available' };
    expect(includeInAiFeed(pokemon)).toBe(false);
    expect(includeInAiFeed(coin)).toBe(false);
  });

  it('leaves out $0, draft and sold listings', () => {
    expect(includeInAiFeed(card)).toBe(true);
    expect(includeInAiFeed({ ...card, price: 0 })).toBe(false);
    expect(includeInAiFeed({ ...card, isDraft: true })).toBe(false);
    expect(includeInAiFeed({ ...card, status: 'sold' })).toBe(false);
  });

  it('describes only Sneakers and Basketball Cards', () => {
    expect(MARKETPLACE_SECTIONS).toEqual(['Sneakers', 'Basketball Cards']);
    expect(MARKETPLACE_DESCRIPTION).toMatch(/basketball cards/i);
    expect(MARKETPLACE_DESCRIPTION).toMatch(/sneakers/i);
    expect(MARKETPLACE_DESCRIPTION).not.toMatch(/Pokémon|coins/i);
  });
});
