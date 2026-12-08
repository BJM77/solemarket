import Link from 'next/link';
import type { Metadata } from 'next';
import ProductGrid from '@/components/products/ProductGrid';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import ItemListSchema from '@/components/seo/ItemListSchema';
import { pageAlternates } from '@/lib/seo/alternates';
import { pageOpenGraph } from '@/lib/seo/og';
import { getLiveListings } from '@/lib/seo/landing-listings.server';
import { PERTH_DESCRIPTION, PERTH_TITLE, perthPickupListings } from '@/lib/seo/perth';

// Listings come from the shared 10-minute cached read; refresh the page on the same schedule.
export const revalidate = 600;

export const metadata: Metadata = {
  title: PERTH_TITLE,
  description: PERTH_DESCRIPTION,
  alternates: pageAlternates('/perth'),
  openGraph: pageOpenGraph({ title: PERTH_TITLE, description: PERTH_DESCRIPTION, path: '/perth' }),
};

const LINK = 'underline font-semibold hover:text-primary';
const CHIP = 'inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors';

export default async function PerthPage() {
  const listings = perthPickupListings(await getLiveListings());

  return (
    <div className="min-h-screen pb-20">
      <BreadcrumbSchema items={[{ name: 'Home', item: '/' }, { name: 'Perth', item: '/perth' }]} />
      <ItemListSchema name={PERTH_TITLE} description={PERTH_DESCRIPTION} urlPath="/perth" listings={listings} />

      <div className="bg-orange-950 text-white py-12 lg:py-20 mb-8">
        <div className="container mx-auto px-4">
          <nav aria-label="Breadcrumb" className="text-xs font-bold uppercase tracking-widest text-orange-100/70 mb-4">
            <Link href="/" className="hover:underline">Home</Link> / Perth
          </nav>
          <h1 className="text-4xl md:text-6xl font-black uppercase tracking-tight mb-6">Basketball cards &amp; sneakers in Perth</h1>
          <p className="text-xl text-orange-100/80 max-w-3xl leading-relaxed">
            Benched is based in Perth, WA. Buy basketball cards and sneakers from Benched sellers and pay by cash when you pick
            up in Perth, or by PayID. Pickup is arranged with each seller, so you can inspect the item before you pay.
          </p>
        </div>
      </div>

      <div className="container mx-auto px-4">
        <h2 className="text-2xl font-black uppercase mb-2">
          {listings.length > 0 ? 'Latest listings with local pickup' : 'No pickup listings right now'}
        </h2>
        {listings.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground mb-4">
              Newest live listings whose seller offers local pickup. Check the listing and message the seller to arrange a time and place.
            </p>
            <ProductGrid products={listings} priorityCount={4} />
          </>
        ) : (
          <p className="text-muted-foreground mb-4">
            Browse all <Link href="/cards" className={LINK}>basketball cards</Link> and <Link href="/shoes" className={LINK}>sneakers</Link>, then message the seller about pickup.
          </p>
        )}
      </div>

      <div className="container mx-auto px-4 mt-12 grid gap-8 md:grid-cols-2 max-w-6xl">
        <section aria-labelledby="how-pickup-works">
          <h2 id="how-pickup-works" className="text-2xl font-black uppercase mb-4">How paying works</h2>
          <div className="bg-muted/40 dark:bg-card p-6 rounded-2xl space-y-3 text-muted-foreground leading-relaxed">
            <p>
              Benched doesn&apos;t take or hold payments. You pay the seller directly: cash when you collect, or PayID if the seller has it set up.
            </p>
            <p>
              Benched doesn&apos;t inspect or authenticate items. Meeting in person lets you check the item, its condition and any grading slab before you hand over cash.
            </p>
            <p>
              Not in Perth? Sellers post Australia-wide. See <Link href="/how-it-works" className={LINK}>how Benched works</Link> and our <Link href="/safety-tips" className={LINK}>safety tips</Link>.
            </p>
          </div>
        </section>

        <section aria-labelledby="shop-sections">
          <h2 id="shop-sections" className="text-2xl font-black uppercase mb-4">Shop by section</h2>
          <div className="bg-muted/40 dark:bg-card p-6 rounded-2xl">
            <ul className="flex flex-wrap gap-2">
              <li><Link href="/cards" className={CHIP}>Basketball cards</Link></li>
              <li><Link href="/shoes" className={CHIP}>Sneakers</Link></li>
              <li><Link href="/players" className={CHIP}>Cards by player</Link></li>
              <li><Link href="/sets" className={CHIP}>Cards by set</Link></li>
              <li><Link href="/brand/jordan" className={CHIP}>Jordan</Link></li>
              <li><Link href="/brand/nike" className={CHIP}>Nike</Link></li>
              <li><Link href="/pokemon" className={CHIP}>Pokémon cards</Link></li>
            </ul>
            <p className="mt-6 text-sm text-muted-foreground">
              Selling in Perth? <Link href="/sell" className={LINK}>List for free</Link>: there are no seller fees.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
