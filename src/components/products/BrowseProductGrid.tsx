import type { ComponentProps } from 'react';
import InfiniteProductGrid from '@/components/products/InfiniteProductGrid';
import { getFilterAvailability } from '@/lib/filters/availability.server';
import { storefrontFromFilters, type FilterAvailability } from '@/lib/filters/availability';

/**
 * Server wrapper around the product grid: loads live filter-option availability
 * from the cached lite index so the chips and panel never flash empty brands.
 */
export default async function BrowseProductGrid(
  props: ComponentProps<typeof InfiniteProductGrid>,
) {
  const filters = props.initialFilterState || {};
  const storefront = props.storefront === 'coins'
    ? 'coins'
    : storefrontFromFilters({ ...filters, storefront: props.storefront });
  let availability: FilterAvailability | null = null;
  try {
    availability = await getFilterAvailability({
      storefront,
      category: typeof filters.category === 'string' ? filters.category : undefined,
    });
  } catch (e) {
    console.error('[filter-availability] grid load failed', e);
    availability = null;
  }
  return <InfiniteProductGrid {...props} availability={availability} />;
}
