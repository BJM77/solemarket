import { describe, it, expect } from 'vitest';
import { DEFAULT_SITE_CONFIG, mergeSiteConfig, refreshStaleMarketplaceCopy, safeColor, siteConfigCss } from './site-config';

describe('site config', () => {
  it('fills new sections into old documents', () => {
    const c = mergeSiteConfig({ branding: { ...DEFAULT_SITE_CONFIG.branding, primaryColor: '#123456' } } as any);
    expect(c.branding.primaryColor).toBe('#123456');
    expect(c.footer.columns.length).toBeGreaterThan(0);
    expect(c.categoryHeaders.cards.title).toBe('Basketball Cards');
    expect(c.announcement.enabled).toBe(false);
  });

  it('accepts hex/HSL colours and rejects injection', () => {
    expect(safeColor('#f26c0d')).toBe('#f26c0d');
    expect(safeColor('25 90% 50%')).toBe('25 90% 50%');
    expect(safeColor('red;}</style><script>')).toBeUndefined();
  });

  it('renders SSR CSS variables and fonts', () => {
    const css = siteConfigCss(mergeSiteConfig({ fonts: { body: 'Inter', heading: 'Montserrat' } } as any));
    expect(css).toContain('--primary:25 89% 50%');
    expect(css).toContain('--font-body:var(--font-inter)');
    expect(css).toContain('h1,h2,h3,h4{font-family:var(--font-heading)');
    expect(css).not.toContain('<');
  });
});

describe('coins are off benched.au', () => {
  it('has no coins link in the default menus or footer', () => {
    const hrefs = [
      ...DEFAULT_SITE_CONFIG.menus.flatMap((m) => [m.href, ...(m.subItems || []).map((s) => s.href)]),
      ...DEFAULT_SITE_CONFIG.footer.columns.flatMap((c) => c.links.map((l) => l.href)),
    ];
    expect(hrefs.some((h) => h.startsWith('/coins'))).toBe(false);
    const also = DEFAULT_SITE_CONFIG.footer.columns.find((c) => c.title === 'Also on Benched');
    expect(also?.links.map((l) => l.label)).toContain('Pokémon');
  });

  it('strips coins links from saved settings', () => {
    const c = mergeSiteConfig({
      menus: [
        { id: 'a', label: 'Coins', href: '/coins', enabled: true, order: 1 },
        { id: 'b', label: 'More', href: '#', enabled: true, order: 2, subItems: [{ label: 'Gold', href: '/coins?subCategory=Gold' }, { label: 'WTB', href: '/wtb' }] },
      ],
      footer: { ...DEFAULT_SITE_CONFIG.footer, columns: [{ id: 'f5', title: 'Also on Benched', links: [{ label: 'Coins & Bullion', href: '/coins' }, { label: 'Pokémon', href: '/pokemon' }] }] },
      hero: { ...DEFAULT_SITE_CONFIG.hero, buttons: [{ id: '1', label: 'Shop Coins', href: '/coins', bgColor: '#000', textColor: '#fff' }, { id: '2', label: 'Shop Cards', href: '/cards', bgColor: '#000', textColor: '#fff' }] },
    } as any);
    expect(c.menus.map((m) => m.label)).toEqual(['More']);
    expect(c.menus[0].subItems?.map((s) => s.label)).toEqual(['WTB']);
    expect(c.footer.columns[0].links.map((l) => l.label)).toEqual(['Pokémon', 'Perth pickup']);
    expect(c.hero.buttons.map((b) => b.label)).toEqual(['Shop Cards']);
  });
});

describe('stale marketplace copy', () => {
  it('replaces known coin-less defaults and leaves custom copy alone', () => {
    expect(refreshStaleMarketplaceCopy('Buy and sell basketball cards and sneakers.')).toBe(
      'Buy and sell basketball cards, sneakers and coins.',
    );
    expect(refreshStaleMarketplaceCopy("Australia's Basketball Card & Sneaker Marketplace")).toBe(
      "Australia's Basketball Card, Sneaker & Coin Marketplace",
    );
    expect(refreshStaleMarketplaceCopy('Specialising in Perth coins.')).toBe('Specialising in Perth coins.');
    const merged = mergeSiteConfig({
      hero: { ...DEFAULT_SITE_CONFIG.hero, subText1: 'Buy and sell basketball cards and sneakers.' },
      footer: { ...DEFAULT_SITE_CONFIG.footer, tagline: "Australia's Basketball Card & Sneaker Marketplace" },
    } as any);
    expect(merged.hero.subText1).toBe('Buy and sell basketball cards, sneakers and coins.');
    expect(merged.footer.tagline).toBe("Australia's Basketball Card, Sneaker & Coin Marketplace");
  });
});


describe('honest copy, clean links and the Perth link in saved settings', () => {
  const saved = mergeSiteConfig({
    hero: { ...DEFAULT_SITE_CONFIG.hero, h1TitleLine1: 'Australia’s Premier', h1TitleLine2: 'Marketplace.' },
    sections: [{
      id: 'sec-lineup', type: 'lineup', title: 'Shop the Lineup', subtitle: 'Browse premier sneaker brands authenticated by experts', enabled: true, order: 1,
      items: [
        { id: 'l1', name: 'Jordan', href: '/shoes?subCategory=Jordan&brand=Jordan' },
        { id: 'l6', name: 'Reebok', href: '/shoes?subCategory=Reebok&brand=Reebok' },
      ],
    }],
    footer: { ...DEFAULT_SITE_CONFIG.footer, columns: [
      { id: 'f2', title: 'Brands', links: [{ label: 'Jordan', href: '/brand/jordan' }] },
      { id: 'f5', title: 'Also on Benched', links: [{ label: 'Pokémon', href: '/pokemon' }] },
    ] },
    categoryHeaders: {
      shoes: { title: 'All Sneakers', intro: 'Buy and sell authentic sneakers from Australian collectors.' },
      cards: { title: 'Basketball Cards', intro: 'Graded cards from verified Australian sellers.' },
    },
    seo: { defaultTitle: 'Benched | Sneakers, Basketball & Pokémon Cards & Coins Australia', defaultDescription: 'Custom description', ogImageUrl: '' },
  } as any);

  it('replaces the "authenticated by experts" claim and other unbacked phrases', () => {
    expect(saved.sections[0].subtitle).toBe('Shop sneakers by brand, listed by Australian sellers');
    expect(saved.categoryHeaders.shoes.intro).toBe('Buy and sell sneakers from Australian collectors.');
    expect(saved.categoryHeaders.cards.intro).toBe('Graded cards from Australian sellers.');
    expect(JSON.stringify(DEFAULT_SITE_CONFIG)).not.toMatch(/authenticated by experts/i);
  });

  it('swaps the keyword-free default H1 but keeps custom headings', () => {
    expect(saved.hero.h1TitleLine1).toBe('BASKETBALL CARDS');
    expect(saved.hero.h1TitleLine2).toBe('& SNEAKERS.');
    const custom = mergeSiteConfig({ hero: { ...DEFAULT_SITE_CONFIG.hero, h1TitleLine1: 'Perth Card Shop', h1TitleLine2: 'Open now' } } as any);
    expect(custom.hero.h1TitleLine1).toBe('Perth Card Shop');
  });

  it('points brand tiles at the clean brand page and leaves other filters alone', () => {
    expect(saved.sections[0].items.map((i) => i.href)).toEqual(['/brand/jordan', '/shoes?subCategory=Reebok&brand=Reebok']);
  });

  it('adds the Perth link to "Also on Benched" once', () => {
    const also = saved.footer.columns.find((c) => c.title === 'Also on Benched')!;
    expect(also.links.map((l) => l.href)).toEqual(['/pokemon', '/perth']);
    expect(mergeSiteConfig(saved).footer.columns.flatMap((c) => c.links).filter((l) => l.href === '/perth')).toHaveLength(1);
    expect(mergeSiteConfig(null).footer.columns.flatMap((c) => c.links).filter((l) => l.href === '/perth')).toHaveLength(1);
  });

  it('refreshes the old default homepage title and leaves custom descriptions alone', () => {
    expect(saved.seo.defaultTitle).toBe('Benched | Basketball Cards & Sneakers Marketplace Australia');
    expect(saved.seo.defaultDescription).toBe('Custom description');
  });
});
