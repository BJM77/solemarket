/**
 * Internal links should point at one clean URL per idea, not at filtered/search variants
 * (/shoes?subCategory=Jordan&brand=Jordan, /browse?category=Sneakers&search=jordan, /cards?q=Panini).
 * cleanSectionHref maps those to the matching brand page (/brand/<slug>) or topic landing page
 * (/shoes/<slug>, /cards/<slug>) when one exists, and leaves every other link unchanged.
 * Client-safe: no Firestore or large config imports.
 */
import { KNOWN_BRANDS } from '@/lib/seo/brands';

/** Brand pages that make sense from a card link (Jordan on /cards means Michael Jordan, not the shoe brand). */
const CARD_BRANDS = new Set(['panini', 'topps']);
const SHOE_BRANDS = new Set<string>((KNOWN_BRANDS as readonly string[]).filter((b) => !CARD_BRANDS.has(b)));

/**
 * Topic landing pages keyed by section and the exact search term they cover
 * (mirrors SEO_TOPICS in src/config/seo-topics.ts; a unit test keeps them in sync).
 */
export const TOPIC_LINKS: Record<'shoes' | 'cards', Record<string, string>> = {
  shoes: {
    'jordan 1': 'jordan-1-retro-high',
    'kobe 6': 'kobe-6-protro',
    'yeezy 350': 'yeezy-boost-350',
    'jordan 4': 'jordan-4-retro',
    kobe: 'kobe',
    lebron: 'lebron',
    kd: 'kd',
    curry: 'curry',
    'gt cut': 'gt-cut',
    'dunk low': 'nike-dunk-low-pandas',
  },
  cards: {
    'panini prizm': 'panini-prizm-basketball',
    wembanyama: 'victor-wembanyama-rookie',
    optic: 'donruss-optic-basketball',
    'michael jordan': 'michael-jordan-cards',
  },
};

/** Params that only name what to show; anything else (price, sort, size...) is a real filter. */
const NAMING_PARAMS = new Set(['category', 'subCategory', 'brand', 'search', 'q']);

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function cleanSectionHref(href: string): string {
  if (typeof href !== 'string' || !href.includes('?')) return href;
  let url: URL;
  try {
    url = new URL(href, 'https://benched.au');
  } catch {
    return href;
  }
  if (url.origin !== 'https://benched.au') return href;
  const path = url.pathname.replace(/\/$/, '');
  if (!['/shoes', '/browse', '/cards'].includes(path)) return href;
  const keys = Array.from(url.searchParams.keys());
  if (!keys.length || keys.some((k) => !NAMING_PARAMS.has(k))) return href;

  const category = (url.searchParams.get('category') || '').toLowerCase();
  const section: 'shoes' | 'cards' | null =
    path === '/shoes' || (path === '/browse' && category === 'sneakers') ? 'shoes'
      : path === '/cards' || (path === '/browse' && /card/.test(category)) ? 'cards'
        : null;
  if (!section) return href;

  const terms = ['brand', 'subCategory', 'search', 'q']
    .map((k) => (url.searchParams.get(k) || '').trim())
    .filter(Boolean);
  // Every naming param must agree on one term (e.g. subCategory=Jordan&brand=Jordan).
  const distinct = Array.from(new Set(terms.map((t) => t.toLowerCase())));
  if (distinct.length !== 1) return href;
  const term = distinct[0];

  const slug = slugify(term);
  const brands = section === 'shoes' ? SHOE_BRANDS : CARD_BRANDS;
  if (brands.has(slug)) return `/brand/${slug}`;
  const topic = TOPIC_LINKS[section][term];
  if (topic) return `/${section}/${topic}`;
  return href;
}
