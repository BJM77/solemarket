import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE_URL } from '@/config/brand';
import { pageAlternates } from '@/lib/seo/alternates';
import { pageOpenGraph } from '@/lib/seo/og';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import { entityItemCount, entityPath, type CardEntity, type EntityKind } from '@/lib/seo/card-entities';

const CHIP = 'inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors';

const COPY: Record<EntityKind, { path: string; hub: string; title: string; h1: string; other: { href: string; label: string } }> = {
  player: {
    path: '/players', hub: 'Players', title: 'Basketball Card Players | Cards for Sale in Australia', h1: 'Basketball cards by player',
    other: { href: '/sets', label: 'Browse by set' },
  },
  set: {
    path: '/sets', hub: 'Sets', title: 'Basketball Card Sets | Cards for Sale in Australia', h1: 'Basketball cards by set',
    other: { href: '/players', label: 'Browse by player' },
  },
};

export function directoryDescription(kind: EntityKind, count: number): string {
  const noun = kind === 'player' ? 'players' : 'sets';
  return count > 0
    ? `Browse ${count} basketball card ${noun} with cards for sale on Benched in Australia, each with live listings and recent Benched sold prices.`
    : `Basketball card ${noun} with cards for sale on Benched in Australia.`;
}

/** Metadata for /players and /sets. Noindex while there is nothing to list. */
export function directoryMetadata(kind: EntityKind, count: number): Metadata {
  const c = COPY[kind];
  const description = directoryDescription(kind, count);
  return {
    title: c.title,
    description,
    alternates: pageAlternates(c.path),
    ...(count > 0 ? {} : { robots: { index: false, follow: true } }),
    openGraph: pageOpenGraph({ title: c.title, description, path: c.path }),
  };
}

export default function EntityDirectory({ kind, entities }: { kind: EntityKind; entities: CardEntity[] }) {
  const c = COPY[kind];
  const site = (SITE_URL || 'https://benched.au').replace(/\/$/, '');
  const noun = kind === 'player' ? 'players' : 'sets';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: c.h1,
    description: directoryDescription(kind, entities.length),
    url: `${site}${c.path}`,
    ...(entities.length ? {
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: entities.length,
        itemListElement: entities.map((e, i) => ({
          '@type': 'ListItem', position: i + 1, url: `${site}${entityPath(kind, e.slug)}`, name: e.name,
        })),
      },
    } : {}),
  };
  return (
    <div className="min-h-screen pb-20">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
      <BreadcrumbSchema items={[{ name: 'Home', item: '/' }, { name: c.hub, item: c.path }]} />
      <div className="bg-orange-950 text-white py-12 lg:py-20 mb-8">
        <div className="container mx-auto px-4">
          <h1 className="text-4xl md:text-6xl font-black uppercase tracking-tight mb-6">{c.h1}</h1>
          <p className="text-xl text-orange-100/80 max-w-3xl leading-relaxed">
            Every {kind === 'player' ? 'player' : 'set'} below has at least three cards that are for sale or have sold on Benched.
            Each page shows the live listings, the price range and recent Benched sold prices.
          </p>
        </div>
      </div>
      <div className="container mx-auto px-4">
        {entities.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {entities.map((e) => (
              <li key={e.slug}>
                <Link href={entityPath(kind, e.slug)} className="block rounded-2xl border border-border bg-card p-4 hover:border-primary transition-colors">
                  <span className="block font-black">{e.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {e.live.length} live, {e.sold.length} sold ({entityItemCount(e)} total)
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No {noun} have enough cards to list yet. <Link href="/cards" className="underline font-semibold">Browse all basketball cards</Link>.</p>
        )}
        <ul className="flex flex-wrap gap-2 mt-10">
          <li><Link href={c.other.href} className={CHIP}>{c.other.label}</Link></li>
          <li><Link href="/cards" className={CHIP}>All basketball cards</Link></li>
        </ul>
      </div>
    </div>
  );
}
