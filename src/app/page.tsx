import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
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
import { SeoFaqSection } from "@/components/seo/SeoFaqSection";

const HOME_FAQS = [
  {
    question: "Where can I buy and sell NBA basketball cards in Australia with no seller fees?",
    answer: "Benched (benched.au) is an Australian peer-to-peer marketplace based in Perth, Western Australia dedicated to basketball cards and sneakers. Listing is 100% free with 0% seller fees, and prices are in Australian Dollars (AUD).",
  },
  {
    question: "How does payment work on Benched?",
    answer: "Buyers pay the seller directly via Australian PayID or cash on pickup in Perth. Benched does not hold funds or charge checkout commissions, so collectors keep 100% of their sale.",
  },
  {
    question: "Do sellers on Benched ship Australia-wide?",
    answer: "Yes. Most sellers offer tracked shipping across Australia via Australia Post, Team Global Express, or Sendle, as well as local cash pickup in Perth, WA.",
  },
  {
    question: "Can I bundle multiple basketball cards for a discount?",
    answer: "Yes. Eligible listings in Bronze, Silver, and Gold tiers automatically unlock multi-card bundle savings in your cart, and Gold or Silver packages let you mix and match lower tiers too.",
  },
];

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
      <HeroModern />
      <Suspense fallback={<TrendingSkeleton />}>
        <CardsSection />
      </Suspense>
      <WorthLookupCard compact />
      <Suspense fallback={<TrendingSkeleton />}>
        <ShoesSection />
      </Suspense>
      <section className="py-6 md:py-10 bg-background">
        <div className="container mx-auto px-4 md:px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto pt-6 md:pt-8 border-t border-slate-200 dark:border-white/10">
            <div className="text-center">
              <div className="text-xl md:text-3xl font-black text-slate-900 dark:text-white mb-0.5 md:mb-1">Local</div>
              <div className="text-[11px] md:text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest">Verified Auth</div>
            </div>
            <div className="text-center">
              <div className="text-xl md:text-3xl font-black text-slate-900 dark:text-white mb-0.5 md:mb-1">Community</div>
              <div className="text-[11px] md:text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest">Peer-to-Peer</div>
            </div>
            <div className="text-center">
              <div className="text-xl md:text-3xl font-black text-primary mb-0.5 md:mb-1">{listingCount.toLocaleString('en-AU')}</div>
              <div className="text-[11px] md:text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest">Active Listings</div>
            </div>
            <div className="text-center">
              <div className="text-xl md:text-3xl font-black text-slate-900 dark:text-white mb-0.5 md:mb-1">0%</div>
              <div className="text-[11px] md:text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest">Selling Fees</div>
            </div>
          </div>
        </div>
      </section>
      <MarketPulseTeaser />
      <BrandLogos />
      <CategoryGrid />
      <CardCategoryGrid />
      <TrustBar />
      <SeoFaqSection heading="Benched Australia — Common Questions" questions={HOME_FAQS} />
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