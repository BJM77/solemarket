import { Suspense } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';
import { getProductById } from '@/lib/firebase/firestore';
import ProductDetailsModern from '@/components/products/ProductDetailsModern';
import ProductSchema from '@/components/seo/ProductSchema';
import { getPublishedReviewsForSchema, getShippingSettingsForSchema } from '@/lib/seo/listing-schema-data.server';
import BreadcrumbSchema from '@/components/seo/BreadcrumbSchema';
import { getProductUrl } from '@/lib/utils/url';
import { isListingIndexable } from '@/lib/seo/listing-status';
import { listingSeoTitle, listingSeoDescription, listingShareTitle, schemaSeller } from '@/lib/seo/listing-seo';
import { getPublicSellerInfo } from '@/app/actions/seller/public-seller';
import { determineProductStorefrontId, STOREFRONTS } from '@/config/storefronts';
import { pokemonPublicUrl } from '@/lib/storefront-routing';
import ScrollListingToTop from '@/components/navigation/scroll-listing-to-top';
import { ListingDetailsFallback } from '@/components/products/ListingDetailsFallback';
import { PrimeListingNav } from '@/components/products/PrimeListingNav';
import { seedDirectNeighborsFromProduct } from '@/lib/listing-nav/fetch-page';

/**
 * Pokémon / TCG listing page inside the Pokémon storefront shell. On pokemon.benched.au,
 * middleware serves /cards/{slug}/{id} from here. Anything that isn't a trading card game
 * listing goes to its own page on benched.au, so the Pokémon site never shows basketball,
 * sneaker or coin listings. Canonical stays benched.au/cards/... until the storefront launches.
 */
export const revalidate = 300;
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

interface Props {
  params: Promise<{ slug: string; id: string }>;
}

type UrlFields = Parameters<typeof getProductUrl>[0];

function urlFields(id: string, product: Record<string, any>, withBrandSize = true): UrlFields {
  return {
    id,
    title: product.title,
    category: product.category,
    subCategory: product.subCategory,
    storefrontId: product.storefrontId,
    ...(withBrandSize ? { brand: product.brand, size: product.size } : {}),
  };
}

function canonicalUrlFor(path: string): string {
  return `${STOREFRONTS.pokemon.launched ? STOREFRONTS.pokemon.origin : STOREFRONTS.basketball.origin}${path}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const product = await getProductById(id);
  if (!product || determineProductStorefrontId(product as any) !== 'pokemon') {
    return { title: 'Listing not found', robots: { index: false } };
  }
  const sellerInfo = product.sellerId ? await getPublicSellerInfo(product.sellerId).catch(() => null) : null;
  const title = listingSeoTitle(product);
  const shareTitle = listingShareTitle(product);
  const description = listingSeoDescription(product, sellerInfo as Record<string, any> | null);
  const canonicalUrl = canonicalUrlFor(getProductUrl(urlFields(id, product as any)));
  const ogImage = `${STOREFRONTS.basketball.origin}/og-image/${id}`;
  return {
    title,
    description,
    ...(!isListingIndexable(product as any) && { robots: { index: false, follow: true } }),
    alternates: pageAlternates(canonicalUrl),
    openGraph: {
      title: shareTitle,
      description,
      url: canonicalUrl,
      images: [{ url: ogImage, width: 1200, height: 630, alt: product.title }],
    },
    other: {
      'product:price:amount': String(product.price ?? ''),
      'product:price:currency': 'AUD',
    },
    twitter: { card: 'summary_large_image', title: shareTitle, description, images: [ogImage] },
  };
}

export default async function PokemonListingPage({ params }: Props) {
  const { slug, id } = await params;
  const product = await getProductById(id);
  if (!product) notFound();

  const canonicalPath = getProductUrl(urlFields(id, product as any));

  // Not a trading card game listing: it lives on benched.au (or the coins storefront).
  if (determineProductStorefrontId(product as any) !== 'pokemon') {
    permanentRedirect(`${STOREFRONTS.basketball.origin}${canonicalPath}`);
  }

  if (product.status === 'deleted' || (product as any).status === 'removed') permanentRedirect('/pokemon');

  // One URL per listing: /cards/{slug}/{id} (served from here on pokemon.benched.au).
  const titleOnlyPath = getProductUrl(urlFields(id, product as any, false));
  const requested = `/cards/${slug}/${id}`;
  if (requested !== canonicalPath && requested !== titleOnlyPath) permanentRedirect(canonicalPath);

  const { getSimilarProductsByCategory } = await import('@/app/actions/marketplace/products');
  const [similarProducts, sellerInfo, navSeed, shippingSettings, schemaReviews] = await Promise.all([
    getSimilarProductsByCategory(id, product.category, 12),
    product.sellerId ? getPublicSellerInfo(product.sellerId).catch(() => null) : Promise.resolve(null),
    seedDirectNeighborsFromProduct(product).catch(() => null),
    getShippingSettingsForSchema(),
    getPublishedReviewsForSchema(id),
  ]);
  const related = (similarProducts || []).filter((p: any) => determineProductStorefrontId(p) === 'pokemon').slice(0, 6);

  return (
    <>
      <ScrollListingToTop />
      {navSeed && <PrimeListingNav seed={navSeed} />}
      <meta property="og:type" content="product" />
      <ProductSchema
        product={product}
        url={canonicalUrlFor(canonicalPath)}
        shipping={shippingSettings}
        reviews={schemaReviews}
        seller={schemaSeller(sellerInfo as Record<string, any> | null, STOREFRONTS.basketball.origin, product.sellerId)}
      />
      <BreadcrumbSchema
        items={[
          { name: 'Pokémon & trading cards', item: pokemonPublicUrl('/') },
          { name: product.title, item: canonicalUrlFor(canonicalPath) },
        ]}
      />
      <Suspense fallback={<ListingDetailsFallback product={product} />}>
        <ProductDetailsModern
          productId={id}
          initialProduct={product}
          initialSeller={sellerInfo as any}
          initialRelatedProducts={related}
        />
      </Suspense>
    </>
  );
}
