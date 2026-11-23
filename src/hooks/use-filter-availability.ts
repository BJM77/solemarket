'use client';

import { useEffect, useState } from 'react';
import type { FilterAvailability, FilterContext } from '@/lib/filters/availability';

/**
 * Live filter-option lists for the current storefront/section.
 * Pass `initial` from a server component to avoid a client fetch (and a flash
 * of empty options). If the request fails, the result is `null` and the UI
 * falls back to the static lists.
 */
export function useFilterAvailability(
  ctx: FilterContext & { initial?: FilterAvailability | null },
): FilterAvailability | null | undefined {
  const [availability, setAvailability] = useState<FilterAvailability | null | undefined>(ctx.initial);

  useEffect(() => {
    if (ctx.initial) {
      setAvailability(ctx.initial);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({ storefront: ctx.storefront });
    if (ctx.category) params.set('category', ctx.category);
    fetch(`/api/filters/availability?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('unavailable');
        const data = await res.json();
        if (!cancelled) setAvailability(data.availability ?? null);
      })
      .catch(() => {
        if (!cancelled) setAvailability(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ctx.storefront, ctx.category, ctx.initial]);

  return availability;
}
