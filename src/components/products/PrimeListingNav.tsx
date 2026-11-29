'use client';

import { useLayoutEffect } from 'react';
import type { SequenceState } from '@/lib/listing-nav/sequence';
import { adoptDirectSeed } from '@/lib/listing-nav/store';

/**
 * Seeds Previous/Next when a listing was opened without a browse-grid context
 * (a shared link, a refresh, a bookmark). A sequence already started from a
 * category or search grid is left alone.
 */
export function PrimeListingNav({ seed }: { seed: SequenceState }) {
  useLayoutEffect(() => {
    adoptDirectSeed(seed);
  }, [seed]);
  return null;
}
