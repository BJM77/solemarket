import { describe, expect, it } from 'vitest';
import robots from './robots';

describe('robots', () => {
  const manifest = robots();

  it('allows major AI search and training crawlers to read the public site and AI feeds', () => {
    const rules = Array.isArray(manifest.rules) ? manifest.rules : [manifest.rules];
    const ai = rules.find((rule) => Array.isArray(rule.userAgent) && rule.userAgent.includes('GPTBot'));
    expect(ai).toBeTruthy();
    expect(ai?.userAgent).toEqual(expect.arrayContaining([
      'GPTBot',
      'OAI-SearchBot',
      'ChatGPT-User',
      'ClaudeBot',
      'Claude-User',
      'Claude-SearchBot',
      'PerplexityBot',
      'Perplexity-User',
      'Google-Extended',
      'Applebot-Extended',
      'CCBot',
    ]));
    const allow = Array.isArray(ai?.allow) ? ai?.allow : [ai?.allow];
    expect(allow).toEqual(expect.arrayContaining(['/', '/api/ai-feed', '/llms.txt', '/llms-full.txt']));
  });

  it('points crawlers at the main sitemap', () => {
    const sitemaps = Array.isArray(manifest.sitemap) ? manifest.sitemap : [manifest.sitemap];
    expect(sitemaps?.some((s) => String(s).endsWith('/sitemap.xml'))).toBe(true);
  });

  it('blocks private, API and faceted search routes but keeps public pages crawlable', () => {
    const rules = Array.isArray(manifest.rules) ? manifest.rules : [manifest.rules];
    const all = rules.find((rule) => rule.userAgent === '*');
    const disallow = (Array.isArray(all?.disallow) ? all?.disallow : [all?.disallow]) as string[];
    expect(disallow).toEqual(expect.arrayContaining(['/api/', '/admin/', '/checkout', '/profile/', '/sign-in']));
    for (const pub of ['/', '/cards', '/shoes', '/perth', '/players', '/sets', '/brand/', '/pokemon']) {
      expect(disallow.some((d) => d === pub || (d.endsWith('/') && pub.startsWith(d)))).toBe(false);
    }
    expect(disallow).toEqual(expect.arrayContaining(['/*?q=*', '/*?sort=*']));
  });
});
