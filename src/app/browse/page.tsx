import { Suspense } from 'react';
import BrowseProductGrid from '@/components/products/BrowseProductGrid';
import { getProducts } from '@/services/product-service';
import { searchProducts, configuredProvider } from '@/lib/search';
import { unstable_cache } from 'next/cache';

// Browse results are cached per filter combination for 2 minutes and busted by
// revalidateTag('products') whenever a listing is created/updated.
const getCachedProducts = unstable_cache(
  async (params: Parameters<typeof getProducts>[0]) => searchProducts(params),
  ['browse-products'],
  { revalidate: 120, tags: ['products'] }
);
import type { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';
import { pageOpenGraph } from '@/lib/seo/og';
import { composeCategoryTitle } from '@/lib/seo/browse-heading';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import { browseAllDescription } from '@/lib/seo/page-descriptions';
import { siteWideSearchScope } from '@/lib/search/scope';


export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const q = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const category = typeof resolvedParams.category === 'string' ? resolvedParams.category : '';

  let title = 'Shop Basketball Cards, Sneakers & Coins';
  const description = browseAllDescription(q, category);

  if (q && category) {
    title = `Buy ${q} in ${category}`;
  } else if (q) {
    title = `Search Results for "${q}"`;
  } else if (category) {
    title = `Buy ${category} in Australia`;
  }

  const hasFilters = Object.keys(resolvedParams).filter(k => k !== 'category' && resolvedParams[k] !== undefined).length > 0;
  const isSearch = !!q;

  return {
    title,
    description,
    robots: (isSearch || hasFilters) ? 'noindex, follow' : 'index, follow',
    openGraph: pageOpenGraph({ title, description, path: '/browse' }),
    alternates: pageAlternates('/browse')
  };
}

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const resolvedParams = await searchParams;
  const searchTerm = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const subCategoryParam = typeof resolvedParams.subCategory === 'string' ? resolvedParams.subCategory : undefined;
  const brandParam = typeof resolvedParams.brand === 'string' ? resolvedParams.brand : undefined;
  const sizesParam = typeof resolvedParams.sizes === 'string' ? resolvedParams.sizes.split(',') : undefined;
  const conditionsParam = typeof resolvedParams.conditions === 'string' ? resolvedParams.conditions.split(',') : undefined;
  const verifiedOnlyParam = resolvedParams.verifiedOnly === 'true';
  const sortParam = typeof resolvedParams.sort === 'string' ? resolvedParams.sort : undefined;
  const manufacturerParam = typeof resolvedParams.manufacturer === 'string' ? resolvedParams.manufacturer : undefined;

  // Price range handling
  let priceRangeParam: [number, number] | undefined = undefined;
  if (typeof resolvedParams.priceRange === 'string') {
    const parts = resolvedParams.priceRange.split(',').map(Number);
    if (parts.length === 2 && !parts.some(isNaN)) {
      priceRangeParam = [parts[0], parts[1]] as [number, number];
    }
  }

  // Initial Server Fetch
  let initialProductsData;
  const targetCategory = typeof resolvedParams.category === 'string' ? resolvedParams.category : undefined;
  // A plain keyword search covers the whole site: Pokémon/TCG and coin listings are left out of
  // the main browse grid, so "pikachu" or "sovereign" found nothing here before.
  const searchEverything = siteWideSearchScope(searchTerm, targetCategory, subCategoryParam);

  try {
    initialProductsData = await getCachedProducts({
      q: searchTerm,
      category: targetCategory,
      subCategory: subCategoryParam,
      brand: brandParam,
      sizes: sizesParam,
      conditions: conditionsParam,
      verifiedOnly: verifiedOnlyParam,
      priceRange: priceRangeParam,
      manufacturer: manufacturerParam,
      sort: sortParam,
      ...searchEverything,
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
          { name: 'Browse Marketplace', item: '/browse' },
        ]}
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
          key={targetCategory || 'all'}
          searchProvider={configuredProvider()}
          pageTitle={searchTerm ? `Results for "${searchTerm}"` : subCategoryParam ? composeCategoryTitle(subCategoryParam, targetCategory) : (targetCategory ? `All ${targetCategory}` : 'The Lineup')}
          pageDescription="Browse items from thousands of sellers."
          initialFilterState={{
            q: searchTerm,
            category: targetCategory,
            subCategory: subCategoryParam,
            brand: brandParam,
            sizes: sizesParam,
            conditions: conditionsParam,
            verifiedOnly: verifiedOnlyParam,
            priceRange: priceRangeParam,
            manufacturer: manufacturerParam,
            sort: sortParam,
            ...searchEverything,
          }}
          initialData={initialProductsData} // Pass initial data
          titleAsH1={true}
        />
        <div className="container mx-auto px-4 mt-24 pt-16 border-t border-slate-100 dark:border-white/5 max-w-4xl">
            <h2 className="text-3xl font-black uppercase mb-6 tracking-tight">The Benched Lineup: Australia&apos;s Premier Marketplace</h2>
            <p className="text-lg text-muted-foreground leading-relaxed mb-6">
                Explore the full lineup of authentic sneakers, collector cards and coins on Benched. Our marketplace is designed specifically for the Australian hobby community, offering a secure peer-to-peer platform where buyers and sellers can trade with confidence. From deadstock grails and performance basketball shoes to PSA-graded trading cards and rare coins, our selection is curated by local enthusiasts.
            </p>
            <p className="text-lg text-muted-foreground leading-relaxed">
                By eliminating seller fees and letting buyers pay sellers directly by PayID or cash on pickup, Benched provides the most transparent way to upgrade your collection. Based in Perth and serving all of Australia, we pride ourselves on being the fastest and safest secondary market for the modern collector.
            </p>
        </div>
      </Suspense>
    </>
  );
}

