import { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';
import { filteredPageRobots } from '@/lib/seo/filtered-pages';
import { notFound } from 'next/navigation';
import { isKnownBrand, brandDisplayName } from '@/lib/seo/brands';
import { brandHasListings } from '@/lib/seo/brand-exists';
import BrowseProductGrid from '@/components/products/BrowseProductGrid';
import { getBrandListings } from '@/lib/seo/landing-listings.server';
import { pageOpenGraph } from '@/lib/seo/og';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import ItemListSchema from '@/components/seo/ItemListSchema';
import { brandLandingDescription } from '@/lib/seo/page-descriptions';

// The grid reads search params, so render per request (listings come from a cached read).
export const dynamic = 'force-dynamic';

/** Server-rendered first page; brands with more live listings than this fall back to client paging. */
const SSR_LIMIT = 60;

interface Props {
  params: Promise<{ brand: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { brand } = await params;
  // Sorted/filtered variants (?sort=, ?sizes=...) point at the clean brand page and stay out of the index.
  const filtered = Boolean(filteredPageRobots(searchParams ? await searchParams : undefined));
  const displayBrand = brandDisplayName(brand);
  const known = isKnownBrand(brand);

  const title = `Buy ${displayBrand} in Australia`;
  const description = brandLandingDescription(displayBrand);
  const path = `/brand/${brand.toLowerCase()}`;
  // Only curated brand pages with live stock are indexable; arbitrary /brand/<anything> URLs are not.
  const live = known ? await getBrandListings(displayBrand, SSR_LIMIT + 1) : [];
  return {
    title,
    description,
    alternates: pageAlternates(`https://benched.au${path}`),
    ...(known && live.length > 0 && !filtered ? {} : { robots: { index: false, follow: true } }),
    openGraph: pageOpenGraph({ title, description, path }),
  };
}

export default async function BrandPage({ params }: Props) {
  const { brand } = await params;

  if (!brand) {
    notFound();
  }

  const displayBrand = brandDisplayName(brand);
  // Unknown brand with no listings: real 404 instead of an empty page with 200.
  if (!isKnownBrand(brand) && (await brandHasListings(displayBrand)) === false) {
    notFound();
  }

  // First page rendered on the server so listings are in the initial HTML.
  const live = await getBrandListings(displayBrand, SSR_LIMIT + 1);
  const initialData = live.length <= SSR_LIMIT ? { products: live, hasMore: false } : undefined;

  // Brand pre-applied (matches brand, subCategory or title keyword); the grid adds the
  // standard sort control, filter panel, chips and counts on top.
  return (
    <div className="pt-4">
      <BreadcrumbSchema items={[{ name: 'Home', item: '/' }, { name: 'Browse', item: '/browse' }, { name: displayBrand, item: `/brand/${brand.toLowerCase()}` }]} />
      {isKnownBrand(brand) && (
        <ItemListSchema name={`${displayBrand} for sale in Australia`} urlPath={`/brand/${brand.toLowerCase()}`} listings={live.slice(0, SSR_LIMIT)} />
      )}
      <BrowseProductGrid
        pageTitle={displayBrand}
        pageDescription={`${displayBrand} listings from Australian sellers on Benched.`}
        intro={`${displayBrand} listings from Australian sellers. Pay the seller directly by PayID or cash on pickup.`}
        initialFilterState={{ subCategory: displayBrand, brand: displayBrand }}
        initialData={initialData}
        titleAsH1
      />
    </div>
  );
}
