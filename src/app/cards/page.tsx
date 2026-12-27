import { getPublishedSiteConfig } from '@/lib/site-config/server';
import { Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import BrowseProductGrid from '@/components/products/BrowseProductGrid';
import { getCachedCategoryProducts } from '@/lib/cache/products';
import type { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';
import { filteredPageRobots } from '@/lib/seo/filtered-pages';
import { pageOpenGraph } from '@/lib/seo/og';
import { composeCategoryTitle } from '@/lib/seo/browse-heading';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import ItemListSchema from '@/components/seo/ItemListSchema';
import SectionPaginationServer from '@/components/seo/SectionPaginationServer';
import { SEO_TOPICS } from '@/config/seo-topics';
import HubEntityLinks from '@/components/seo/HubEntityLinks';
import { SeoFaqSection } from '@/components/seo/SeoFaqSection';
import { browseCardsDescription } from '@/lib/seo/page-descriptions';

const CARD_FAQS = [
  {
    question: 'What basketball cards can I find on Benched Australia?',
    answer: 'Collectors list NBA, WNBA, and NBL singles including Panini Prizm, Select, Donruss Optic, Mosaic, Topps Chrome, rookie cards (RC), autographs, numbered parallels, and graded slabs (PSA, BGS, SGC, CGC) priced in AUD.',
  },
  {
    question: 'How do multi-card Bronze, Silver, and Gold bundle deals work?',
    answer: 'Add eligible cards from the same seller to unlock bundle pricing automatically in your cart. Bronze packages combine Bronze cards, Silver packages let you mix Silver and Bronze, and Gold packages let you mix Gold, Silver, and Bronze for the biggest saving.',
  },
  {
    question: 'Can I make an offer on a basketball card?',
    answer: 'Yes. Open any available listing and click Make an Offer to send an AUD offer directly to the seller, or message them to ask about combined Australia Post shipping or Perth pickup.',
  },
];

const CARD_TOPICS = SEO_TOPICS.filter((t) => t.category === 'Collector Cards');

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const q = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const category = typeof resolvedParams.category === 'string' ? resolvedParams.category : '';

  let title = 'Buy Basketball Cards in Australia | NBA, WNBA & NBL Cards';
  const description = browseCardsDescription(q, category);

  if (q && category) {
    title = `Buy ${q} Cards in ${category}`;
  } else if (q) {
    title = `Search Results for "${q}" Cards`;
  } else if (category) {
    title = `Buy ${category} Trading Cards`;
  }

  return {
    title,
    description,
    alternates: pageAlternates('/cards'),
    // Filtered/search/sort/price variants: canonical is the clean page, and they stay out of the index.
    ...(filteredPageRobots(resolvedParams) ? { robots: filteredPageRobots(resolvedParams) } : {}),
    openGraph: pageOpenGraph({ title, description, path: '/cards' }),
  };
}

export default async function CardsBrowsePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const header = (await getPublishedSiteConfig()).categoryHeaders.cards;
  const resolvedParams = await searchParams;
  const searchTerm = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const categoryParam = typeof resolvedParams.category === 'string' ? resolvedParams.category : 'Collector Cards';
  const subCategoryParam = typeof resolvedParams.subCategory === 'string' ? resolvedParams.subCategory : undefined;

  // Initial Server Fetch
  let initialProductsData;
  try {
    initialProductsData = await getCachedCategoryProducts({
      q: searchTerm,
      category: categoryParam,
      subCategory: subCategoryParam,
      sort: typeof resolvedParams.sort === 'string' ? resolvedParams.sort : undefined,
      page: 1,
      limit: 24
    });
  } catch (error) {
    console.error("Initial fetch failed (likely missing index):", error);
    // return undefined to let client fetch and show error
    initialProductsData = undefined;
  }

  return (
    <>
      <BreadcrumbSchema
        items={[
          { name: 'Home', item: '/' },
          { name: 'Cards', item: '/cards' },
        ]}
      />
      <ItemListSchema
        name="Basketball Cards"
        description="NBA, WNBA and NBL basketball cards from Australian collectors."
        urlPath="/cards"
        listings={initialProductsData?.products ?? []}
      />
      <Suspense fallback={
        <div className="container mx-auto px-4 py-8">
          <div className="h-12 w-64 bg-muted animate-pulse rounded-lg mb-8" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="aspect-square bg-muted animate-pulse rounded-2xl" />
            ))}
          </div>
        </div>
      }>
        <BrowseProductGrid
          key={categoryParam}
          pageTitle={searchTerm ? `Results for "${searchTerm}"` : subCategoryParam ? composeCategoryTitle(subCategoryParam, 'Cards') : header.title || 'All Collector Cards'}
          pageDescription="Browse basketball cards from Australian collectors."
          intro={!searchTerm && !subCategoryParam ? header.intro || undefined : undefined}
          initialFilterState={{
            q: searchTerm,
            category: categoryParam,
            subCategory: subCategoryParam,
            status: 'available'
          }}
          initialData={initialProductsData} // Pass initial data
          titleAsH1={true}
        />
      </Suspense>
      {Object.keys(resolvedParams).every((k) => k === 'view') && <SectionPaginationServer section="cards" />}
      <nav aria-label="Popular Basketball Card Collections" className="container mx-auto px-4 py-8 border-t border-border/50 mt-4">
        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-3">
          Shop Popular Basketball Card Sets &amp; Players
        </p>
        <ul className="flex flex-wrap gap-2">
          {CARD_TOPICS.map((topic) => (
            <li key={topic.slug}>
              <Link
                href={`/cards/${topic.slug}`}
                className="inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors"
              >
                {topic.h1}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {Object.keys(resolvedParams).every((k) => k === 'view') && (
        <Suspense fallback={null}>
          <HubEntityLinks />
        </Suspense>
      )}
      {Object.keys(resolvedParams).every((k) => k === 'view') && (
        <SeoFaqSection heading="Buying Basketball Cards in Australia — FAQ" questions={CARD_FAQS} />
      )}
    </>
  );
}

