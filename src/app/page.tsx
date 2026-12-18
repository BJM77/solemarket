import { Suspense } from "react";
import Link from "next/link";
import { getActiveProducts, getActiveListingCount } from "@/app/actions/marketplace/products";
import { pickJustListed } from "@/lib/home/just-listed";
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

function isCardProduct(p: { category?: string; subCategory?: string }) {
  const cat = `${p.category || ''} ${p.subCategory || ''}`.toLowerCase();
  return cat.includes('card') || cat.includes('slab') || cat.includes('wax') || cat.includes('pack');
}

function isShoeProduct(p: { category?: string; subCategory?: string }) {
  const cat = `${p.category || ''} ${p.subCategory || ''}`.toLowerCase();
  return cat.includes('shoe') || cat.includes('sneaker') || cat.includes('footwear') || cat.includes('kick');
}

async function CardsSection() {
  const latest = await getActiveProducts(80);
  const cards = pickJustListed((latest || []).filter(isCardProduct));
  return <TrendingGrid products={cards} title="Latest Basketball Cards for Sale" hideHeader layout="homeRail" priorityCount={5} className="bg-background pt-2 md:pt-4 pb-4 md:pb-8 relative overflow-hidden" />;
}

async function ShoesSection() {
  const latest = await getActiveProducts(80);
  const shoes = pickJustListed((latest || []).filter(isShoeProduct));
  return <TrendingGrid products={shoes} title="Latest Basketball Sneakers for Sale" hideHeader layout="homeRail" className="bg-background pt-2 md:pt-4 pb-4 md:pb-8 relative overflow-hidden" />;
}

import TopBannerAd from "@/components/home/TopBannerAd";
import { MarketPulseTeaser } from "@/components/home/MarketPulseTeaser";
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
      <Suspense fallback={<TrendingSkeleton />}>
        <CardsSection />
      </Suspense>
      <WorthLookupCard compact />
      <Suspense fallback={<TrendingSkeleton />}>
        <ShoesSection />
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
                Benched is a Perth-based, peer-to-peer marketplace for <Link href="/cards" className="text-primary underline underline-offset-4">basketball cards</Link> and <Link href="/shoes" className="text-primary underline underline-offset-4">sneakers</Link>. Listing is free with no seller fees. Buyers pay the seller directly by PayID, or by cash on pickup <Link href="/perth" className="text-primary underline underline-offset-4">in Perth</Link>, and sellers ship Australia-wide.
            </p>
            <p className="text-lg md:text-xl text-muted-foreground leading-relaxed">
                Look for NBA rookies, PSA and BGS graded slabs, Panini Prizm and Topps Chrome parallels, Jordans, Kobes and performance basketball shoes. Every listing is written by its seller, so check the photos, condition and grading details, and message the seller before you buy.
            </p>
        </div>
      </section>
    </main>
  );
}