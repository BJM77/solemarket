import type { Product } from '@/lib/types'
import type { SchemaSeller } from '@/lib/seo/listing-seo';
import type { ShippingSettings } from '@/lib/pricing';
import { buildProductJsonLd, jsonLdString, type SchemaReview } from '@/lib/seo/product-jsonld';

type Props = {
  product: Product
  siteUrl?: string
  /** Canonical listing URL (coins and Pokémon listings live on their own hosts). */
  url?: string
  /** The actual seller (store or person); the offer omits seller when unknown. */
  seller?: SchemaSeller | null
  /** The shipping fee and free-shipping threshold the checkout really charges. */
  shipping?: ShippingSettings
  /** Published verified-purchase reviews for this listing; ratings are only output when there are some. */
  reviews?: SchemaReview[] | null
}

export default function ProductSchema({ product, siteUrl, url, seller = null, shipping, reviews = null }: Props) {
  const jsonLd = buildProductJsonLd({ product, siteUrl, url, seller, shipping, reviews });
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }}
    />
  )
}
