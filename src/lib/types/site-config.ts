import { isCoinsHref } from '@/lib/coin-listings';
import { DEFAULT_CARD_ROOM_ITEMS } from '@/lib/home/card-room';
import { cleanSectionHref } from '@/lib/seo/clean-links';

export interface CategoryCardItem {
  id: string;
  name: string;
  logo?: string;
  iconName?: string;
  href: string;
  color?: string;
}

export interface HomepageSectionConfig {
  id: string;
  type: 'lineup' | 'card_room' | 'vault' | 'custom';
  title: string;
  subtitle?: string;
  enabled: boolean;
  order: number;
  customClasses?: string;
  items: CategoryCardItem[];
}

export interface HeroButtonConfig {
  id: string;
  label: string;
  href: string;
  bgColor: string; // e.g. 'bg-primary' or hex code
  textColor: string;
}

export interface HeroConfig {
  h1TitleLine1: string;
  h1TitleLine2: string;
  subText1: string;
  subText2: string;
  buttons: HeroButtonConfig[];
}

export interface BrandingTheme {
  primaryColor: string; // HSL or Hex string (e.g. '25 90% 50%' or '#f26c0d')
  buttonColor: string;
  buttonTextColor: string;
  tickerBgColor: string;
  tickerTextColor: string;
  logoUrl: string;       // Secondary court brand image (/benched.png)
  siteLogoUrl: string;   // Main header site logo (/benchedlogo.png)
  logoDarkUrl: string;
}

export interface MenuItemSubItem {
  label: string;
  href: string;
  iconName?: string;
}

export interface MenuItem {
  id: string;
  label: string;
  href: string;
  enabled: boolean;
  order: number;
  subItems?: MenuItemSubItem[];
}

export interface FooterLink { label: string; href: string }
export interface FooterColumn { id: string; title: string; links: FooterLink[] }
export interface FooterConfig {
  tagline: string;
  columns: FooterColumn[];
  /** Shown after the year; defaults to the legal company name. */
  copyright: string;
  showNewsletter: boolean;
}

/** Fonts preloaded by the root layout (next/font). Admin picks one per role. */
export const FONT_OPTIONS = ['Outfit', 'Inter', 'Space Grotesk', 'Montserrat'] as const;
export type FontOption = (typeof FONT_OPTIONS)[number];
export interface FontConfig { body: FontOption; heading: FontOption }

export interface SeoDefaultsConfig {
  defaultTitle: string;
  defaultDescription: string;
  /** Absolute URL or site path; empty = built-in branded image. */
  ogImageUrl: string;
}

export type CategoryKey = 'shoes' | 'cards' | 'coins';
export interface CategoryHeaderConfig { title: string; intro: string }

export interface AnnouncementConfig {
  enabled: boolean;
  text: string;
  href?: string;
  bgColor: string;
  textColor: string;
  /** Toggle for the secondary "Site Under Construction / Enquiries" bar in the header. */
  constructionBarEnabled?: boolean;
  /** Custom text for the secondary enquiries bar in the header. */
  constructionBarText?: string;
}

export interface SiteConfig {
  branding: BrandingTheme;
  hero: HeroConfig;
  sections: HomepageSectionConfig[];
  menus: MenuItem[];
  footer: FooterConfig;
  fonts: FontConfig;
  seo: SeoDefaultsConfig;
  categoryHeaders: Record<CategoryKey, CategoryHeaderConfig>;
  announcement: AnnouncementConfig;
  updatedAt?: number;
}

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  branding: {
    primaryColor: '25 89% 50%',
    buttonColor: '#f26c0d',
    buttonTextColor: '#ffffff',
    tickerBgColor: '#18181b',
    tickerTextColor: '#ffffff',
    logoUrl: '/benched.png',
    siteLogoUrl: '/benchedlogo.png',
    logoDarkUrl: '/benchedlogo.png',
  },
  hero: {
    h1TitleLine1: 'BASKETBALL CARDS',
    h1TitleLine2: '& SNEAKERS.',
    subText1: 'Buy and sell basketball cards, sneakers and coins.',
    subText2: '',
    buttons: [
      { id: '1', label: 'Shop Sneakers', href: '/shoes', bgColor: '#f26c0d', textColor: '#ffffff' },
      { id: '2', label: 'Shop Cards', href: '/cards', bgColor: '#f26c0d', textColor: '#ffffff' },
      { id: '3', label: 'Card Drops', href: '/card-drops', bgColor: '#f26c0d', textColor: '#ffffff' },
    ],
  },
  sections: [
    {
      id: 'sec-lineup',
      type: 'lineup',
      title: 'Shop the Lineup',
      subtitle: 'Shop sneakers by brand, listed by Australian sellers',
      enabled: true,
      order: 1,
      customClasses: 'py-16 bg-background',
      items: [
        { id: 'l1', name: 'Jordan', logo: '/brand-logos/svg/jordan.svg', href: '/shoes?subCategory=Jordan&brand=Jordan', color: 'bg-red-50/50 dark:bg-red-950/10' },
        { id: 'l2', name: 'Nike', logo: '/brand-logos/svg/nike.svg', href: '/shoes?subCategory=Nike&brand=Nike', color: 'bg-orange-50/50 dark:bg-orange-950/10' },
        { id: 'l3', name: 'Adidas', logo: '/brand-logos/svg/adidas.svg', href: '/shoes?subCategory=Adidas&brand=Adidas', color: 'bg-orange-50/50 dark:bg-orange-950/10' },
        { id: 'l4', name: 'New Balance', logo: '/brand-logos/svg/new-balance.svg', href: '/shoes?subCategory=New%20Balance&brand=New%20Balance', color: 'bg-green-50/50 dark:bg-green-950/10' },
        { id: 'l5', name: 'Under Armour', logo: '/brand-logos/svg/under-armour.svg', href: '/shoes?subCategory=Under%20Armour&brand=Under%20Armour', color: 'bg-slate-100/50 dark:bg-slate-800/10' },
        { id: 'l6', name: 'Reebok', logo: '/brand-logos/svg/reebok.svg', href: '/shoes?subCategory=Reebok&brand=Reebok', color: 'bg-orange-50/50 dark:bg-orange-950/10' },
        { id: 'l7', name: 'Puma', logo: '/brand-logos/svg/puma.svg', href: '/shoes?subCategory=Puma&brand=Puma', color: 'bg-yellow-50/50 dark:bg-yellow-950/10' },
        { id: 'l8', name: 'Converse', logo: '/brand-logos/svg/converse.svg', href: '/shoes?subCategory=Converse&brand=Converse', color: 'bg-zinc-100/50 dark:bg-zinc-800/10' },
        { id: 'l9', name: 'Kobe', logo: '/brand-logos/svg/kobe.svg', href: '/shoes?subCategory=Kobe&brand=Kobe', color: 'bg-purple-50/50 dark:bg-purple-950/10' },
      ]
    },
    {
      id: 'sec-card-room',
      type: 'card_room',
      title: 'The Card Room',
      subtitle: 'Basketball cards, rookies, grails & PSA slabs',
      enabled: true,
      order: 2,
      customClasses: 'py-16 bg-background/60 border-t border-border',
      items: DEFAULT_CARD_ROOM_ITEMS
    },
  ],
  menus: [
    { id: 'm1', label: 'Shoes', href: '/shoes', enabled: true, order: 1 },
    { id: 'm2', label: 'Cards', href: '/cards', enabled: true, order: 2 },
    { id: 'm3', label: 'Sellers', href: '/sellers', enabled: true, order: 3 },
    { 
      id: 'm5', 
      label: 'The Lineup', 
      href: '#', 
      enabled: true, 
      order: 4,
      subItems: [
        { label: 'Browse All', href: '/browse', iconName: 'Store' },
        { label: 'Seller Directory', href: '/sellers', iconName: 'Store' },
        { label: 'Top 10 Stores', href: '/top-stores', iconName: 'TrendingUp' },
        { label: 'Multi-Listing Deals', href: '/multilisting-deals', iconName: 'LayoutGrid' },
        { label: 'Wanted to Buy (WTB)', href: '/wtb', iconName: 'Search' },
      ]
    }
  ],
  footer: {
    tagline: 'Buy and sell basketball cards, sneakers and coins',
    copyright: '',
    showNewsletter: true,
    columns: [
      { id: 'f1', title: 'Marketplace', links: [
        { label: 'New Arrivals', href: '/browse?sort=newest' },
        { label: 'Sneakers', href: '/shoes' },
        { label: 'Basketball Cards', href: '/cards' },
        { label: 'Wanted to Buy', href: '/wtb' },
        { label: 'Card Drops', href: '/card-drops' },
      ] },
      { id: 'f2', title: 'Brands', links: [
        { label: 'Nike', href: '/brand/nike' },
        { label: 'Jordan', href: '/brand/jordan' },
        { label: 'Adidas', href: '/brand/adidas' },
        { label: 'Panini', href: '/brand/panini' },
      ] },
      { id: 'f3', title: 'Support', links: [
        { label: 'Buyer Guides', href: '/guides' },
        { label: 'Selling Guide', href: '/sell' },
        { label: 'Size Guide', href: '/size-guide' },
        { label: 'Help Center', href: '/help' },
      ] },
      { id: 'f4', title: 'Company', links: [
        { label: 'About Benched', href: '/about' },
        { label: 'Contact', href: '/contact' },
        { label: 'Terms', href: '/terms' },
        { label: 'Privacy', href: '/privacy' },
        { label: 'Authenticity and integrity', href: '/authenticity' },
        { label: 'Prohibited Items', href: '/prohibited-items' },
        { label: 'Report infringement', href: '/report-infringement' },
      ] },
      { id: 'f5', title: 'Also on Benched', links: [
        { label: 'Pokémon', href: '/pokemon' },
        { label: 'Perth pickup', href: '/perth' },
        { label: 'Seller Hub', href: '/sellers' },
      ] },
    ],
  },
  fonts: { body: 'Outfit', heading: 'Outfit' },
  seo: {
    defaultTitle: 'Benched | Basketball Cards & Sneakers Marketplace Australia',
    defaultDescription: "Buy and sell basketball cards, graded slabs and sneakers from Australian collectors, plus Pokémon cards and coins. Pay the seller by PayID or cash.",
    ogImageUrl: '',
  },
  categoryHeaders: {
    shoes: { title: 'All Sneakers', intro: 'Buy and sell sneakers from Australian collectors: Jordan, Nike, adidas, New Balance and more. Pay sellers directly by PayID or cash on pickup in Perth.' },
    cards: { title: 'Basketball Cards', intro: 'NBA, WNBA and NBL basketball cards, raw and graded (PSA, BGS, CGC), from Australian sellers. Pay sellers directly by PayID or cash on pickup in Perth.' },
    coins: { title: 'All Rare Coins', intro: 'Rare Australian and world coins, banknotes and bullion from local collectors. Check grades and certificates on each listing, and pay sellers directly by PayID or cash on pickup.' },
  },
  announcement: {
    enabled: false,
    text: '',
    href: '',
    bgColor: '#f26c0d',
    textColor: '#ffffff',
    constructionBarEnabled: true,
    constructionBarText: 'Site Under Construction — New Seller Enquiries & Contact',
  },
};

/**
 * Saved site_config in Firestore still has older marketplace wording that
 * leaves coins out. Replace only those known default phrases so the live
 * homepage and footer mention coins without a database write. Custom copy is left alone.
 */
const STALE_MARKETPLACE_COPY: Record<string, string> = {
  'Buy and sell basketball sneakers and cards.': 'Buy and sell basketball cards, sneakers and coins.',
  'Buy and sell basketball sneakers and cards': 'Buy and sell basketball cards, sneakers and coins',
  'Buy and sell basketball cards and sneakers.': 'Buy and sell basketball cards, sneakers and coins.',
  'Buy and sell basketball cards and sneakers': 'Buy and sell basketball cards, sneakers and coins',
  "Australia's Basketball Card & Sneaker Marketplace": "Australia's Basketball Card, Sneaker & Coin Marketplace",
  'Benched | Basketball Cards & Sneakers Australia': 'Benched | Basketball Cards & Sneakers Marketplace Australia',
  'Benched | Sneakers, Basketball & Pokémon Cards & Coins Australia': 'Benched | Basketball Cards & Sneakers Marketplace Australia',
  "Australia's marketplace for basketball cards and sneakers. Buy and sell NBA cards, graded slabs and basketball shoes from Australian collectors.": "Buy and sell basketball cards, graded slabs and sneakers from Australian collectors, plus Pokémon cards and coins. Pay the seller by PayID or cash.",
  "Australia's marketplace for sneakers, collector cards (basketball and Pokémon) and rare coins. Buy and sell with Australian collectors; pay by PayID or cash.": "Buy and sell basketball cards, graded slabs and sneakers from Australian collectors, plus Pokémon cards and coins. Pay the seller by PayID or cash.",
};

export function refreshStaleMarketplaceCopy(value: string | undefined | null): string {
  if (!value) return value as string;
  const normalised = value.replace(/\u2019/g, "'");
  return STALE_MARKETPLACE_COPY[normalised] ?? value;
}

/**
 * Claims Benched can't back up (it doesn't authenticate or verify items; buyers pay the seller
 * directly). Saved copy in Firestore may still carry them, so rewrite just those phrases.
 */
const UNBACKED_CLAIMS: [RegExp, string][] = [
  [/^browse premier sneaker brands authenticated by experts\.?$/i, 'Shop sneakers by brand, listed by Australian sellers'],
  [/\bauthentic sneakers\b/gi, 'sneakers'],
  [/\bfrom verified Australian sellers\b/gi, 'from Australian sellers'],
];

export function withoutUnbackedClaims(value: string | undefined | null): string {
  if (!value) return value as string;
  return UNBACKED_CLAIMS.reduce((text, [re, replacement]) => text.replace(re, replacement), value);
}

/** The old homepage H1 ("Australia's premier marketplace.") named no product; swap only that exact default. */
function refreshHeroHeading(hero: HeroConfig): HeroConfig {
  const norm = (v?: string) => (v || '').replace(/\u2019/g, "'").trim().toUpperCase();
  if (norm(hero.h1TitleLine1) === "AUSTRALIA'S PREMIER" && norm(hero.h1TitleLine2).replace(/\.$/, '') === 'MARKETPLACE') {
    return { ...hero, h1TitleLine1: DEFAULT_SITE_CONFIG.hero.h1TitleLine1, h1TitleLine2: DEFAULT_SITE_CONFIG.hero.h1TitleLine2 };
  }
  return hero;
}

/** One clean URL per idea: brand and topic links go to /brand/<x> or the topic page, not a filtered grid. */
function withCleanLinks(c: SiteConfig): SiteConfig {
  return {
    ...c,
    hero: { ...c.hero, buttons: (c.hero.buttons || []).map((b) => ({ ...b, href: cleanSectionHref(b.href) })) },
    sections: (c.sections || []).map((sec) => ({
      ...sec,
      subtitle: withoutUnbackedClaims(sec.subtitle),
      items: (sec.items || []).map((i) => ({ ...i, href: cleanSectionHref(i.href) })),
    })),
    menus: (c.menus || []).map((m) => ({
      ...m,
      href: cleanSectionHref(m.href),
      ...(m.subItems ? { subItems: m.subItems.map((si) => ({ ...si, href: cleanSectionHref(si.href) })) } : {}),
    })),
    footer: {
      ...c.footer,
      columns: (c.footer.columns || []).map((col) => ({ ...col, links: (col.links || []).map((l) => ({ ...l, href: cleanSectionHref(l.href) })) })),
    },
  };
}

/** Saved footers predate the /perth page: add its link to "Also on Benched" (or the last column) once. */
function withPerthLink(c: SiteConfig): SiteConfig {
  const columns = c.footer.columns || [];
  if (!columns.length || columns.some((col) => (col.links || []).some((l) => l.href === '/perth'))) return c;
  let idx = columns.findIndex((col) => /also on benched/i.test(col.title || ''));
  if (idx < 0) idx = columns.length - 1;
  return {
    ...c,
    footer: {
      ...c.footer,
      columns: columns.map((col, i) => (i === idx ? { ...col, links: [...(col.links || []), { label: 'Perth pickup', href: '/perth' }] } : col)),
    },
  };
}

function withRefreshedMarketplaceCopy(c: SiteConfig): SiteConfig {
  const headers = c.categoryHeaders;
  return withPerthLink(withCleanLinks({
    ...c,
    hero: refreshHeroHeading({ ...c.hero, subText1: refreshStaleMarketplaceCopy(c.hero.subText1) || c.hero.subText1 }),
    footer: { ...c.footer, tagline: refreshStaleMarketplaceCopy(c.footer.tagline) || c.footer.tagline },
    seo: {
      ...c.seo,
      defaultTitle: refreshStaleMarketplaceCopy(c.seo.defaultTitle) || c.seo.defaultTitle,
      defaultDescription: refreshStaleMarketplaceCopy(c.seo.defaultDescription) || c.seo.defaultDescription,
    },
    categoryHeaders: headers && {
      shoes: { ...headers.shoes, intro: withoutUnbackedClaims(headers.shoes?.intro) },
      cards: { ...headers.cards, intro: withoutUnbackedClaims(headers.cards?.intro) },
      coins: { ...headers.coins, intro: withoutUnbackedClaims(headers.coins?.intro) },
    },
  }));
}

/** Fill any missing keys from defaults (older documents predate the newer sections). */
export function mergeSiteConfig(data: Partial<SiteConfig> | null | undefined): SiteConfig {
  const d = DEFAULT_SITE_CONFIG;
  if (!data) return withRefreshedMarketplaceCopy(d);
  return withRefreshedMarketplaceCopy(withoutCoinLinks({
    branding: { ...d.branding, ...(data.branding || {}) },
    hero: { ...d.hero, ...(data.hero || {}) },
    sections: data.sections?.length ? data.sections : d.sections,
    menus: data.menus?.length ? data.menus : d.menus,
    footer: { ...d.footer, ...(data.footer || {}), columns: data.footer?.columns?.length ? data.footer.columns : d.footer.columns },
    fonts: { ...d.fonts, ...(data.fonts || {}) },
    seo: { ...d.seo, ...(data.seo || {}) },
    categoryHeaders: {
      shoes: { ...d.categoryHeaders.shoes, ...(data.categoryHeaders?.shoes || {}) },
      cards: { ...d.categoryHeaders.cards, ...(data.categoryHeaders?.cards || {}) },
      coins: { ...d.categoryHeaders.coins, ...(data.categoryHeaders?.coins || {}) },
    },
    announcement: { ...d.announcement, ...(data.announcement || {}) },
    ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
  }));
}

/**
 * Coins and bullion aren't part of benched.au. Saved site settings (Firestore
 * site_config) may still hold links into /coins from before, so drop any menu
 * item, sub-item, footer link, hero button or homepage tile that points there.
 */
export function withoutCoinLinks(c: SiteConfig): SiteConfig {
  const keep = (href: unknown) => !isCoinsHref(href);
  return {
    ...c,
    hero: { ...c.hero, buttons: (c.hero.buttons || []).filter((b) => keep(b.href)) },
    sections: (c.sections || []).map((sec) => ({ ...sec, items: (sec.items || []).filter((i) => keep(i.href)) })),
    menus: (c.menus || [])
      .filter((m) => keep(m.href))
      .map((m) => (m.subItems ? { ...m, subItems: m.subItems.filter((si) => keep(si.href)) } : m)),
    footer: {
      ...c.footer,
      columns: (c.footer.columns || []).map((col) => ({ ...col, links: (col.links || []).filter((l) => keep(l.href)) })),
    },
  };
}

const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|\d{1,3}(\.\d+)?\s+\d{1,3}(\.\d+)?%\s+\d{1,3}(\.\d+)?%|(rgb|hsl)a?\([\d\s.,%]+\))$/;
/** Only allow plain colour values into the SSR <style> tag (prevents CSS/HTML injection). */
export function safeColor(v: string | undefined): string | undefined {
  const t = (v || '').trim();
  return SAFE_COLOR.test(t) ? t : undefined;
}

const FONT_VARS: Record<FontOption, string> = {
  Outfit: '--font-outfit',
  Inter: '--font-inter',
  'Space Grotesk': '--font-space-grotesk',
  Montserrat: '--font-montserrat',
};

/** CSS applied server-side so the first paint already uses the published brand. */
export function siteConfigCss(c: SiteConfig): string {
  const vars: string[] = [];
  // Older saved brand values (old orange HSL, interim marketplace blue) map to the logo orange.
  const LEGACY = ['25 90% 50%', '#f26c0d', '#F26C0D', '221 83% 53%', '#2563eb', '#2563EB'];
  const raw = LEGACY.includes((c.branding.primaryColor || '').trim()) ? '25 89% 50%' : c.branding.primaryColor;
  const primary = safeColor(raw);
  if (primary) vars.push(`--primary:${primary}`, `--ring:${primary}`);
  const pairs: [string, string | undefined][] = [
    ['--btn-primary-bg', c.branding.buttonColor],
    ['--btn-primary-text', c.branding.buttonTextColor],
    ['--ticker-bg', c.branding.tickerBgColor],
    ['--ticker-text', c.branding.tickerTextColor],
  ];
  for (const [k, v] of pairs) { const s = safeColor(v); if (s) vars.push(`${k}:${s}`); }
  const body = FONT_VARS[c.fonts.body] || FONT_VARS.Outfit;
  const heading = FONT_VARS[c.fonts.heading] || FONT_VARS.Outfit;
  vars.push(`--font-body:var(${body})`, `--font-heading:var(${heading})`);
  const headingRule = c.fonts.heading !== c.fonts.body ? `h1,h2,h3,h4{font-family:var(--font-heading),sans-serif}` : '';
  return `html:root,html.dark{${vars.join(';')}}${headingRule}`;
}
