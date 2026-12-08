import { Suspense } from "react";
import Link from "next/link";
import { coinsPublicUrl } from "@/lib/storefront-routing";
import { getFeaturedProducts, getActiveProducts, getActiveListingCount, getMostViewedProducts } from "@/app/actions/marketplace/products";
import { pickJustListed } from "@/lib/home/just-listed";
import { pickPopularListings } from "@/lib/home/popular-listings";
import { HOME_RAIL_COUNT, HOME_RAIL_LAST_TILE_CLASS, HOME_RAIL_MOBILE_COUNT } from "@/lib/home/home-rail";
import HeroModern from "@/components/home/HeroModern";
import BrandLogos from "@/components/home/BrandLogos";
import CategoryGrid from "@/components/home/CategoryGrid";
import CardCategoryGrid from "@/components/home/CardCategoryGrid";
import TrendingGrid from "@/components/home/TrendingGrid";
import TrustBar from "@/components/trust/TrustBar";
import { Skeleton } from "@/components/ui/skeleton";
import { brandConfig } from "@/config/brand";
import type { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';

export const metadata: Metadata = {
  title: {
    absolute: brandConfig.seo.defaultTitle,
  },
  description: brandConfig.seo.defaultDescription,
  alternates: pageAlternates('/'),
};

// Enable ISR with 60 second revalidation for fast homepage loading
export const revalidate = 60;

async function FeaturedSection() {
  // 15 most-viewed main-site listings across the catalogue (3 rows of 5 on desktop;
  // 2 columns × 7 rows on mobile, with the 15th card hidden below md). Prefer items
  // that are not already in Just Listed, and backfill so the rows stay complete.
  const [latest, featured, mostViewed] = await Promise.all([getActiveProducts(40), getFeaturedProducts(40), getMostViewedProducts(40)]);
  const justListed = pickJustListed(latest || []);
  const products = pickPopularListings(
    [...(mostViewed || []), ...(featured || []), ...(latest || [])],
    justListed.map((p: { id: string }) => p.id),
  );
  return <TrendingGrid products={products} title="Popular Listings" layout="homeRail" className="bg-background pt-4 md:pt-8 pb-4 md:pb-8 relative overflow-hidden" />;
}

async function NewArrivalsSection() {
  // 15 newest main-site listings (3 rows of 5 on desktop; 2×7 on mobile).
  const latest = await getActiveProducts(40);
  const products = pickJustListed(latest || []);
  return <TrendingGrid products={products} title="Just Listed" layout="homeRail" priorityCount={5} className="bg-background pt-4 md:pt-8 pb-4 md:pb-8 relative overflow-hidden" />;
}

import TopBannerAd from "@/components/home/TopBannerAd";
import { MarketPulseTeaser } from "@/components/home/MarketPulseTeaser";
import { SizeDropNotice } from "@/components/shoes/SizeDropNotice";
import { WorthLookupCard } from "@/components/research/WorthLookupCard";

function TrendingSkeleton() {
  return (
    <section className="py-8 bg-background">
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex items-end justify-between mb-4 md:mb-8">
          <div>
            <Skeleton className="h-10 w-64 mb-2" />
            <Skeleton className="h-6 w-48" />
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6">
          {[...Array(HOME_RAIL_COUNT)].map((_, i) => (
            <div key={i} className={i === HOME_RAIL_MOBILE_COUNT ? `space-y-3 ${HOME_RAIL_LAST_TILE_CLASS}` : 'space-y-3'}>
              <Skeleton className="h-64 w-full rounded-2xl" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default async function HomePage() {
  const listingCount = await getActiveListingCount();

  return (
    <main>
      <TopBannerAd />
      <HeroModern listingCount={listingCount} />
      <SizeDropNotice />
      <Suspense fallback={<TrendingSkeleton />}>
        <NewArrivalsSection />
      </Suspense>
      <WorthLookupCard compact />
      <Suspense fallback={<TrendingSkeleton />}>
        <FeaturedSection />
      </Suspense>
      <MarketPulseTeaser />
      <BrandLogos />
      <CategoryGrid />
      <CardCategoryGrid />
      <TrustBar />
      <section className="py-24 bg-background border-t border-border">
        <div className="max-w-4xl mx-auto px-4 text-center">
            <h2 className="text-3xl md:text-5xl font-black uppercase mb-8 tracking-tighter">Basketball Cards &amp; Sneakers from Australian Collectors</h2>
            <p className="text-lg md:text-xl text-muted-foreground leading-relaxed mb-6">
                Benched is a Perth-based, peer-to-peer marketplace for <Link href="/cards" className="text-primary underline-offset-4 hover:underline">basketball cards</Link> and <Link href="/shoes" className="text-primary underline-offset-4 hover:underline">sneakers</Link>, with sections for <Link href="/pokemon" className="text-primary underline-offset-4 hover:underline">Pokémon cards</Link> and <a href={coinsPublicUrl('/')} className="text-primary underline-offset-4 hover:underline">coins</a>. Listing is free with no seller fees. Buyers pay the seller directly by PayID, or by cash on pickup <Link href="/perth" className="text-primary underline-offset-4 hover:underline">in Perth</Link>, and sellers ship Australia-wide.
            </p>
            <p className="text-lg md:text-xl text-muted-foreground leading-relaxed">
                Look for NBA rookies, PSA and BGS graded slabs, Panini Prizm and Topps Chrome parallels, Jordans, Kobes and performance basketball shoes. Every listing is written by its seller, so check the photos, condition and grading details, and message the seller before you buy.
            </p>
        </div>
      </section>
    </main>
  );
}