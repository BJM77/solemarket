export type VisitorSourceCategory =
  | 'AI Search / Bot'
  | 'Google Search'
  | 'Search Engine'
  | 'Social'
  | '3rd Party Website'
  | 'Direct';

export interface ClassifiedSource {
  category: VisitorSourceCategory;
  detail: string;
}

const AI_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'openai.com',
  'perplexity.ai',
  'claude.ai',
  'gemini.google.com',
  'copilot.microsoft.com',
  'you.com',
  'phind.com',
  'poe.com',
  'meta.ai',
];

const AI_BOT_UA_RE =
  /GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-Web|Claude-SearchBot|PerplexityBot|Google-Extended|Applebot-Extended|cohere-ai|Meta-ExternalAgent/i;

const SOCIAL_HOSTS = [
  'facebook.com',
  'fb.com',
  'instagram.com',
  'tiktok.com',
  'reddit.com',
  't.co',
  'x.com',
  'twitter.com',
  'youtube.com',
  'youtu.be',
  'discord.com',
  'linkedin.com',
];

const OTHER_SEARCH_HOSTS = [
  'bing.com',
  'duckduckgo.com',
  'search.yahoo.com',
  'yahoo.com',
  'ecosia.org',
  'search.brave.com',
  'baidu.com',
  'yandex.com',
];

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function hostMatches(host: string, list: string[]): boolean {
  return list.some((h) => host === h || host.endsWith(`.${h}`));
}

export function classifyVisitorSource(opts: {
  referrer?: string | null;
  utmSource?: string | null;
  userAgent?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
}): ClassifiedSource {
  const ua = String(opts.userAgent || '');
  const utm = String(opts.utmSource || '').trim().toLowerCase();
  const refHost = opts.referrer ? extractHost(opts.referrer) : '';

  // 1. Known AI crawler User-Agent
  const botMatch = ua.match(AI_BOT_UA_RE);
  if (botMatch) {
    return { category: 'AI Search / Bot', detail: botMatch[0] };
  }

  // 2. AI Search referrer or utm_source (ChatGPT adds ?utm_source=chatgpt.com)
  if (
    (refHost && hostMatches(refHost, AI_HOSTS)) ||
    AI_HOSTS.some((h) => utm.includes(h.split('.')[0]))
  ) {
    return { category: 'AI Search / Bot', detail: refHost || utm || 'AI Search' };
  }

  // 3. Google Search (or Google Ads gclid)
  if ((refHost && /(^|\.)google\.[a-z.]+$/i.test(refHost)) || opts.gclid || utm === 'google') {
    return { category: 'Google Search', detail: refHost || 'google.com.au' };
  }

  // 4. Other Search Engines
  if (refHost && hostMatches(refHost, OTHER_SEARCH_HOSTS)) {
    return { category: 'Search Engine', detail: refHost };
  }

  // 5. Social Media
  if (
    (refHost && hostMatches(refHost, SOCIAL_HOSTS)) ||
    opts.fbclid ||
    ['facebook', 'instagram', 'tiktok', 'reddit', 'youtube', 'twitter', 'x'].includes(utm)
  ) {
    return { category: 'Social', detail: refHost || (opts.fbclid ? 'facebook.com' : utm) };
  }

  // 6. Any other external 3rd party website (exclude benched.au / localhost)
  if (refHost && !refHost.endsWith('benched.au') && refHost !== 'localhost') {
    return { category: '3rd Party Website', detail: refHost };
  }

  if (utm) {
    return { category: '3rd Party Website', detail: utm };
  }

  return { category: 'Direct', detail: 'Direct' };
}
