import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE_URL } from '@/config/brand';
import { pageAlternates } from '@/lib/seo/alternates';
import { pageOpenGraph } from '@/lib/seo/og';
import { getProductUrl } from '@/lib/utils/url';
import ProductGrid from '@/components/products/ProductGrid';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import {
  entityDescription, entityPath, entityQualifies, entityTitle, entityWriteup, formatAud, summarizeEntity,
  type CardEntity, type EntityIndex,
} from '@/lib/seo/card-entities';

const CHIP = 'inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors';

/** Metadata for a player or set page. Pages with too few listings are noindex (and never in the sitemap). */
export function entityMetadata(e: CardEntity): Metadata {
  const path = entityPath(e.kind, e.slug);
  const title = entityTitle(e);
  const description = entityDescription(e, summarizeEntity(e));
  return {
    title,
    description,
    alternates: pageAlternates(path),
    ...(entityQualifies(e) ? {} : { robots: { index: false, follow: true } }),
    openGraph: pageOpenGraph({ title, description, path }),
  };
}

function EntitySchema({ e, description }: { e: CardEntity; description: string }) {
  const site = (SITE_URL || 'https://benched.au').replace(/\/$/, '');
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: entityTitle(e),
    description,
    url: `${site}${entityPath(e.kind, e.slug)}`,
    about: { '@type': e.kind === 'player' ? 'Person' : 'Thing', name: e.name },
    ...(e.live.length ? {
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: e.live.length,
        itemListElement: e.live.map((p, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          url: `${site}${getProductUrl(p)}`,
          name: p.title,
        })),
      },
    } : {}),
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }}
    />
  );
}

function saleDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Perth' });
}

export default function EntityLanding({ entity: e, index }: { entity: CardEntity; index: EntityIndex }) {
  const path = entityPath(e.kind, e.slug);
  const summary = summarizeEntity(e);
  const writeup = entityWriteup(e, summary);
  const description = entityDescription(e, summary);
  const hubName = e.kind === 'player' ? 'Players' : 'Sets';
  const hubPath = e.kind === 'player' ? '/players' : '/sets';

  // Links to the other kind of page, only for pages that are indexable themselves.
  const relatedMap = e.kind === 'player' ? index.sets : index.players;
  const relatedNames = new Set(summary.related.map(([n]) => n));
  const related = [...relatedMap.values()]
    .filter((r) => entityQualifies(r) && relatedNames.has(r.name))
    .slice(0, 12);

  return (
    <div className="min-h-screen pb-20">
      <EntitySchema e={e} description={description} />
      <BreadcrumbSchema items={[{ name: 'Home', item: '/' }, { name: hubName, item: hubPath }, { name: e.name, item: path }]} />
      <div className="bg-orange-950 text-white py-12 lg:py-20 mb-8">
        <div className="container mx-auto px-4">
          <nav aria-label="Breadcrumb" className="text-xs font-bold uppercase tracking-widest text-orange-100/70 mb-4">
            <Link href="/" className="hover:underline">Home</Link> / <Link href={hubPath} className="hover:underline">{hubName}</Link>
          </nav>
          <h1 className="text-4xl md:text-6xl font-black uppercase tracking-tight mb-6">{entityTitle(e)}</h1>
          <p className="text-xl text-orange-100/80 max-w-3xl leading-relaxed">{writeup[0]}</p>
        </div>
      </div>

      <div className="container mx-auto px-4">
        <h2 className="text-2xl font-black uppercase mb-2">
          {e.live.length > 0 ? `${e.live.length} live ${e.live.length === 1 ? 'listing' : 'listings'}` : 'No live listings right now'}
        </h2>
        {e.live.length > 0 ? (
          <ProductGrid products={e.live} priorityCount={4} />
        ) : (
          <p className="text-muted-foreground mb-4">
            Nothing is for sale right now. Browse all <Link href="/cards" className="underline font-semibold">basketball cards</Link>{' '}
            or <Link href="/sell" className="underline font-semibold">list yours</Link>.
          </p>
        )}
        <p className="mt-6 text-sm">
          <Link href="/cards" className="underline font-semibold">See all basketball cards on Benched</Link>
        </p>
      </div>

      <div className="container mx-auto px-4 mt-12 grid gap-8 md:grid-cols-2 max-w-6xl">
        <section aria-labelledby="price-range">
          <h2 id="price-range" className="text-2xl font-black uppercase mb-4">Price range</h2>
          <div className="bg-muted/40 dark:bg-card p-6 rounded-2xl">
            {summary.liveStats ? (
              <dl className="grid grid-cols-3 gap-4 text-center">
                <div><dt className="text-xs font-bold uppercase text-muted-foreground">Lowest</dt><dd className="text-xl font-black">{formatAud(summary.liveStats.min)}</dd></div>
                <div><dt className="text-xs font-bold uppercase text-muted-foreground">Median</dt><dd className="text-xl font-black">{formatAud(summary.liveStats.median)}</dd></div>
                <div><dt className="text-xs font-bold uppercase text-muted-foreground">Highest</dt><dd className="text-xl font-black">{formatAud(summary.liveStats.max)}</dd></div>
              </dl>
            ) : (
              <p className="text-muted-foreground">No live prices to show right now.</p>
            )}
            <p className="mt-4 text-xs text-muted-foreground">Asking prices of live Benched listings, in AUD.</p>
          </div>
        </section>

        <section aria-labelledby="recent-sales">
          <h2 id="recent-sales" className="text-2xl font-black uppercase mb-4">Recent sold prices on Benched</h2>
          <div className="bg-muted/40 dark:bg-card p-6 rounded-2xl">
            {e.sold.length > 0 ? (
              <>
                <ul className="divide-y divide-border">
                  {e.sold.slice(0, 10).map((s) => (
                    <li key={s.id} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{s.title}</span>
                        <span className="text-xs text-muted-foreground">Sold {saleDate(s.soldAtMs)}</span>
                      </span>
                      <span className="font-black whitespace-nowrap">{formatAud(s.price)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs text-muted-foreground">Listing price when the card sold on Benched, in AUD. Benched sales only.</p>
              </>
            ) : (
              <p className="text-muted-foreground">No sales of these cards have been recorded on Benched yet.</p>
            )}
          </div>
        </section>
      </div>

      <div className="container mx-auto px-4 mt-12 max-w-4xl">
        <h2 className="text-3xl font-black mb-6 uppercase">About {e.name} cards on Benched</h2>
        {writeup.slice(1).map((line) => (
          <p key={line} className="text-muted-foreground leading-relaxed mb-4 text-lg">{line}</p>
        ))}
        <p className="text-muted-foreground leading-relaxed text-lg">
          Benched is a peer-to-peer marketplace for Australian collectors. Buyers pay the seller by PayID or cash on pickup
          in Perth. There is no platform fee for buyers or sellers. The figures on this page come from Benched listings and
          sales only.
        </p>

        {related.length > 0 && (
          <nav aria-label={e.kind === 'player' ? `Sets with ${e.name} cards` : `Players in ${e.name}`} className="mt-12">
            <h2 className="text-sm font-black uppercase tracking-widest text-muted-foreground mb-3">
              {e.kind === 'player' ? `Sets with ${e.name} cards` : `Players in this set`}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {related.map((r) => (
                <li key={r.slug}><Link href={entityPath(r.kind, r.slug)} className={CHIP}>{r.name}</Link></li>
              ))}
            </ul>
          </nav>
        )}
        <nav aria-label="More card pages" className="mt-8">
          <ul className="flex flex-wrap gap-2">
            <li><Link href="/players" className={CHIP}>All players</Link></li>
            <li><Link href="/sets" className={CHIP}>All sets</Link></li>
            <li><Link href="/cards" className={CHIP}>All basketball cards</Link></li>
          </ul>
        </nav>
      </div>
    </div>
  );
}
