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

  it('includes Pokémon and coin listings with their canonical URLs', () => {
    const pokemon = buildAiFeedItem('p1', { ...card, title: '2016 Pokémon XY Evolutions Pikachu #35', brand: 'Pokémon', model: '' }, null);
    expect(pokemon.section).toBe('Pokémon & Trading Cards');
    expect(pokemon.product_url).toBe('https://benched.au/cards/2016-pokemon-xy-evolutions-pikachu-35/p1');
    const coin = buildAiFeedItem('c1', { title: '1930 Australian Penny', category: 'Coins', price: 500, status: 'available' }, null);
    expect(coin.section).toBe('Coins & Bullion');
    expect(coin.product_url).toBe('https://benched.au/coins/1930-australian-penny/c1');
  });

  it('leaves out $0, draft and sold listings', () => {
    expect(includeInAiFeed(card)).toBe(true);
    expect(includeInAiFeed({ ...card, price: 0 })).toBe(false);
    expect(includeInAiFeed({ ...card, isDraft: true })).toBe(false);
    expect(includeInAiFeed({ ...card, status: 'sold' })).toBe(false);
  });

  it('describes every section Benched sells', () => {
    expect(MARKETPLACE_SECTIONS).toEqual(['Sneakers', 'Basketball Cards', 'Pokémon & Trading Cards', 'Coins & Bullion']);
    expect(MARKETPLACE_DESCRIPTION).toMatch(/sneakers/);
    expect(MARKETPLACE_DESCRIPTION).toMatch(/Pokémon/);
    expect(MARKETPLACE_DESCRIPTION).toMatch(/coins/);
  });
});
