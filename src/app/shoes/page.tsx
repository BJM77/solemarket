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
import { browseShoesDescription } from '@/lib/seo/page-descriptions';
import { MySizeBar } from '@/components/shoes/MySizeBar';
import { SizeDropNotice } from '@/components/shoes/SizeDropNotice';
import { SeoFaqSection } from '@/components/seo/SeoFaqSection';

const SHOE_FAQS = [
  {
    question: 'What sneaker brands and basketball shoes are listed on Benched?',
    answer: 'Australian sellers list Air Jordan, Nike Basketball (Kobe, LeBron, KD, Ja, Book, Sabrina), adidas, New Balance, ASICS, Puma, Under Armour, and lifestyle sneakers in US sizing priced in AUD.',
  },
  {
    question: 'How do I check authenticity and condition before buying shoes?',
    answer: 'Every shoe listing includes seller photos (including inside size tags), condition labels such as DS (Deadstock/New) or VNDS, and optional Perth cash-on-pickup inspection before you pay.',
  },
  {
    question: 'Are there any buyer or seller fees on sneakers?',
    answer: 'No. Benched charges 0% seller fees. Buyers pay the seller directly via PayID or cash on pickup in Perth, with tracked Australia-wide postage available via Australia Post, Team Global Express, or Sendle.',
  },
];

const SNEAKER_TOPICS = SEO_TOPICS.filter((t) => t.category === 'Sneakers');

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const q = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const category = typeof resolvedParams.category === 'string' ? resolvedParams.category : 'Sneakers';

  let title = 'Buy Sneakers & Basketball Shoes in Australia';
  const description = browseShoesDescription(q, category && category !== 'Sneakers' ? category : '');

  if (q && category) {
    title = `Buy ${q} Sneakers in ${category}`;
  } else if (q) {
    title = `Search Results for "${q}" Sneakers`;
  } else if (category && category !== 'Sneakers') {
    title = `Buy ${category} Sneakers`;
  }

  return {
    title,
    description,
    alternates: pageAlternates('/shoes'),
    // Filtered/search/sort/price variants: canonical is the clean page, and they stay out of the index.
    ...(filteredPageRobots(resolvedParams) ? { robots: filteredPageRobots(resolvedParams) } : {}),
    openGraph: pageOpenGraph({ title, description, path: '/shoes' }),
  };
}

export default async function ShoesBrowsePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const header = (await getPublishedSiteConfig()).categoryHeaders.shoes;
  const resolvedParams = await searchParams;
  const searchTerm = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const categoryParam = typeof resolvedParams.category === 'string' ? resolvedParams.category : 'Sneakers';
  const subCategoryParam = typeof resolvedParams.subCategory === 'string' ? resolvedParams.subCategory : undefined;
  const brandParam = typeof resolvedParams.brand === 'string' ? resolvedParams.brand : undefined;
  const sizesParam = typeof resolvedParams.sizes === 'string' ? resolvedParams.sizes.split(',') : undefined;
  const conditionsParam = typeof resolvedParams.conditions === 'string' ? resolvedParams.conditions.split(',') : undefined;
  const verifiedOnlyParam = resolvedParams.verifiedOnly === 'true';
  const sortParam = typeof resolvedParams.sort === 'string' ? resolvedParams.sort : undefined;
  const manufacturerParam = typeof resolvedParams.manufacturer === 'string' ? resolvedParams.manufacturer : undefined;

  // Initial Server Fetch
  let initialProductsData;
  try {
    initialProductsData = await getCachedCategoryProducts({
      q: searchTerm,
      category: categoryParam,
      subCategory: subCategoryParam,
      brand: brandParam,
      sizes: sizesParam,
      conditions: conditionsParam,
      verifiedOnly: verifiedOnlyParam,
      manufacturer: manufacturerParam,
      sort: sortParam,
      page: 1,
      limit: 24
    });
  } catch (error) {
    console.error("Initial fetch failed (likely missing index):", error);
    initialProductsData = undefined;
  }

  return (
    <>
      <BreadcrumbSchema
        items={[
          { name: 'Home', item: '/' },
          { name: 'Shoes', item: '/shoes' },
        ]}
      />
      <ItemListSchema
        name="Sneakers"
        description="Basketball and lifestyle sneakers from Australian sellers."
        urlPath="/shoes"
        listings={initialProductsData?.products ?? []}
      />
      <Suspense fallback={null}>
        <SizeDropNotice />
        <MySizeBar />
      </Suspense>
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
          pageTitle={searchTerm ? `Results for "${searchTerm}"` : subCategoryParam ? composeCategoryTitle(subCategoryParam, categoryParam) : header.title || 'All Sneakers'}
          pageDescription="Browse sneakers and basketball shoes from Australian sellers."
          intro={!searchTerm && !subCategoryParam ? header.intro || undefined : undefined}
          initialFilterState={{
            q: searchTerm,
            category: categoryParam,
            subCategory: subCategoryParam,
            brand: brandParam,
            sizes: sizesParam,
            conditions: conditionsParam,
            verifiedOnly: verifiedOnlyParam,
            manufacturer: manufacturerParam,
            sort: sortParam,
            status: 'available'
          }}
          initialData={initialProductsData}
          titleAsH1={true}
        />
      </Suspense>
      {Object.keys(resolvedParams).every((k) => k === 'view') && <SectionPaginationServer section="shoes" />}
      <nav aria-label="Popular Sneaker Lines" className="container mx-auto px-4 py-8 border-t border-border/50 mt-4">
        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-3">
          Shop Popular Basketball &amp; Sneaker Lines
        </p>
        <ul className="flex flex-wrap gap-2">
          {SNEAKER_TOPICS.map((topic) => (
            <li key={topic.slug}>
              <Link
                href={`/shoes/${topic.slug}`}
                className="inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors"
              >
                {topic.h1}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {Object.keys(resolvedParams).every((k) => k === 'view') && (
        <SeoFaqSection heading="Buying Basketball Shoes & Sneakers in Australia — FAQ" questions={SHOE_FAQS} />
      )}
    </>
  );
}
