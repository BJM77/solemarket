import { SITE_URL } from '@/config/brand';
import type { Product } from '@/lib/types';
import { getProductUrl } from '@/lib/utils/url';

type Props = {
  name: string;
  description?: string;
  urlPath: string;
  listings: Product[];
};

/** CollectionPage + ItemList for category hubs, so AI and search crawlers can read the first page of listings without executing JavaScript. */
export default function ItemListSchema({ name, description, urlPath, listings }: Props) {
  if (!listings.length) return null;
  const site = (SITE_URL || 'https://benched.au').replace(/\/$/, '');
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    ...(description ? { description } : {}),
    url: `${site}${urlPath}`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: listings.length,
      itemListElement: listings.map((p, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${site}${getProductUrl(p)}`,
        name: p.title,
      })),
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }}
    />
  );
}
