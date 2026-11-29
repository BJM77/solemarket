import type { Metadata } from 'next';
import { SITE_URL } from '@/config/brand';

const siteUrl = (SITE_URL || 'https://benched.au').replace(/\/$/, '');

/** Absolute canonical URL with no trailing slash (except we never emit a bare slash). */
export function canonicalUrl(pathOrUrl: string): string {
  const raw = (pathOrUrl || '/').trim();
  const absolute = /^https?:\/\//i.test(raw)
    ? raw
    : `${siteUrl}${raw.startsWith('/') ? raw : `/${raw}`}`;
  try {
    const u = new URL(absolute);
    const path = u.pathname.replace(/\/+$/, '') || '';
    return `${u.origin}${path}${u.search}`;
  } catch {
    return siteUrl;
  }
}

/**
 * Canonical plus hreflang for the Australian site. Child generateMetadata
 * that sets only `canonical` drops the root layout's languages, so every
 * public page should use this instead of `{ canonical: path }`.
 */
export function pageAlternates(pathOrUrl: string): NonNullable<Metadata['alternates']> {
  const url = canonicalUrl(pathOrUrl);
  return {
    canonical: url,
    languages: {
      'en-AU': url,
      'x-default': url,
    },
  };
}
