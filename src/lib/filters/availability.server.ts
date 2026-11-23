import 'server-only';
import { computeAvailability, type FilterAvailability, type FilterContext } from '@/lib/filters/availability';
import { loadFilterSource } from '@/lib/search/lite-index.server';

/**
 * Live filter-option availability for one storefront/section, from the cached
 * lite index (no extra Firestore read once the search index is warm).
 */
export async function getFilterAvailability(ctx: FilterContext): Promise<FilterAvailability> {
  const { filterRows } = await loadFilterSource();
  return computeAvailability(filterRows, ctx);
}
