'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { cn } from '@/lib/utils/ui';
import { COIN_SUBCATEGORIES } from '@/lib/coin-listings';
import type { CoinListingLike } from '@/lib/coins/facets';
import { visibleCoinSubcategories, visibleCoinTypeOptions, type CoinFilters } from '@/lib/coins/filters';

const ALL_PILLS: { label: string; href: string; match: (p: URLSearchParams) => boolean; kind?: 'all' | 'type' | 'sub'; value?: string }[] = [
  { label: 'All', href: '/coins/browse', match: (p) => !p.get('coinType') && !p.get('subCategory'), kind: 'all' },
  { label: 'Coins', href: '/coins/browse?coinType=coins', match: (p) => p.get('coinType') === 'coins' && !p.get('subCategory'), kind: 'type', value: 'coins' },
  { label: 'Bullion', href: '/coins/browse?coinType=bullion', match: (p) => p.get('coinType') === 'bullion' && !p.get('subCategory'), kind: 'type', value: 'bullion' },
  { label: 'Banknotes', href: '/coins/browse?coinType=banknotes', match: (p) => p.get('coinType') === 'banknotes' && !p.get('subCategory'), kind: 'type', value: 'banknotes' },
  ...COIN_SUBCATEGORIES.map((s) => ({
    label: s,
    href: `/coins/browse?subCategory=${encodeURIComponent(s).replace(/%20/g, '+')}`,
    match: (p: URLSearchParams) => p.get('subCategory') === s,
    kind: 'sub' as const,
    value: s,
  })),
];

function Inner({
  className,
  products,
  selected,
}: {
  className?: string;
  products?: CoinListingLike[];
  selected?: Pick<CoinFilters, 'coinType' | 'subCategory'>;
}) {
  const params = useSearchParams();
  const types = products ? new Set(visibleCoinTypeOptions(products, selected?.coinType).map((t) => t.value)) : null;
  const subs = products ? new Set(visibleCoinSubcategories(products, selected?.subCategory).map((s) => s.toLowerCase())) : null;
  const pills = ALL_PILLS.filter((pill) => {
    if (!products || pill.kind === 'all') return true;
    if (pill.kind === 'type') return types!.has(pill.value as 'coins' | 'bullion' | 'banknotes');
    if (pill.kind === 'sub') return subs!.has((pill.value || '').toLowerCase());
    return true;
  });

  return (
    <div className={cn('w-full overflow-x-auto py-2', className)}>
      <div className="flex min-w-max items-center gap-2">
        {pills.map((pill) => {
          const active = pill.match(params);
          return (
            <Link
              key={pill.label}
              href={pill.href}
              rel="nofollow"
              aria-current={active ? 'page' : undefined}
              className={cn(
                'rounded-full border px-4 py-1.5 text-sm font-bold transition-colors whitespace-nowrap',
                active ? 'border-amber-500 bg-amber-500 text-slate-950' : 'border-border bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {pill.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** Coins storefront category pills (replaces the basketball pills on coins grids). */
export function CoinCategoryPills(props: {
  className?: string;
  products?: CoinListingLike[];
  selected?: Pick<CoinFilters, 'coinType' | 'subCategory'>;
}) {
  return <Suspense fallback={null}><Inner {...props} /></Suspense>;
}
