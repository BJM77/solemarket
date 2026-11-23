/**
 * Canonical shopper-facing filter option lists. Shared by the quick chips,
 * the advanced panel and filter-availability so the UI and the "is this
 * option live?" check always agree.
 */
export const QUICK_SIZES = ['9', '10', '10.5', '11', '12'] as const;

export const QUICK_BRANDS = ['Jordan', 'Nike', 'Adidas', 'Yeezy'] as const;

export const QUICK_PRICES: { label: string; value: [number, number]; id: string }[] = [
  { label: 'Under $200', value: [0, 200], id: '0-200' },
  { label: 'Under $500', value: [0, 500], id: '0-500' },
];

export const QUICK_TIERS: { label: string; value: string }[] = [
  { label: 'Bronze Deals', value: 'bronze' },
  { label: 'Silver Deals', value: 'silver' },
  { label: 'Gold Deals', value: 'gold' },
];

export const DEFAULT_FILTER_CATEGORIES = [
  'Sneakers',
  'Accessories',
  'Collector Cards',
] as const;

export const DEFAULT_SIZES = [
  '4', '4.5', '5', '5.5', '6', '6.5', '7', '7.5', '8', '8.5',
  '9', '9.5', '10', '10.5', '11', '11.5', '12', '12.5', '13', '14', '15',
] as const;

export const DEFAULT_SNEAKER_CONDITIONS = [
  'New with Box',
  'New without Box',
  'New with Defects',
  'Used with Box',
  'Used',
] as const;

export const GRADING_COMPANIES = [
  'PSA',
  'BGS',
  'CGC',
  'SGC',
  'Raw',
] as const;

export const CARD_MANUFACTURERS = [
  'Panini',
  'Topps',
  'Upper Deck',
  'Bowman',
  'Fleer',
  'Skybox',
  'Donruss',
  'Other',
] as const;

export const SNEAKER_BRANDS = [
  'Jordan',
  'Nike',
  'Adidas',
  'Yeezy',
  'New Balance',
  'Asics',
  'Puma',
  'Reebok',
  'Other',
] as const;

export const POPULAR_SNEAKER_MODELS = [
  'Air Jordan 1',
  'Air Jordan 4',
  'Air Jordan 11',
  'Dunk Low',
  'Air Force 1',
  'Kobe 4',
  'Kobe 6',
  'Kobe 8',
  'Yeezy 350',
  'New Balance 550',
  'New Balance 990',
] as const;

export const BASKETBALL_LEAGUES = [
  'NBA',
  'WNBA',
  'NBL',
  'NCAA',
] as const;

export const POPULAR_PLAYERS = [
  'Michael Jordan',
  'Kobe Bryant',
  'LeBron James',
  'Stephen Curry',
  'Victor Wembanyama',
  'Luka Doncic',
  'Anthony Edwards',
  'Giannis Antetokounmpo',
] as const;

export const CARD_GRADES = [
  'PSA 10',
  'PSA 9',
  'BGS 9.5',
  'BGS 9',
  'CGC 10',
  'CGC 9.5',
  'Raw',
] as const;

export const CARD_SUB_CATEGORIES = [
  'Basketball Cards',
  'Sports Cards',
  'Jordan',
  'Kobe',
  'Curry',
  'LeBron',
  'Rookies',
  'Signed',
  'Other',
] as const;

export const DEAL_TIERS: { label: string; value: string }[] = [
  { label: 'Bronze', value: 'bronze' },
  { label: 'Silver', value: 'silver' },
  { label: 'Gold', value: 'gold' },
  { label: 'Platinum', value: 'platinum' },
];

export const SIZE_GENDERS: { label: string; value: string }[] = [
  { label: 'All', value: 'all' },
  { label: "Men's", value: 'men' },
  { label: "Women's", value: 'women' },
  { label: "Kids'", value: 'kids' },
];
