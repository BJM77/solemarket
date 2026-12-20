
'use client';

import type { Product } from '@/lib/types';
import ProductCard from './ProductCard';
import EmptyState from '../ui/EmptyState';
import { Package, Upload } from 'lucide-react';
import { QuickView } from './QuickView';
import { Button } from '../ui/button';
import Link from 'next/link';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { homeRailItemClassName } from '@/lib/home/home-rail';

// 2 / 3 / 5 columns so 15 homepage-rail items fill complete rows from md up.
// Below md the 15th card is hidden (2 columns × 7 rows). Ultra-tight gallery spacing.
const HOME_RAIL_GRID = 'w-screen max-w-[100vw] ml-[calc(50%-50vw)] px-1.5 md:w-auto md:max-w-full md:ml-0 md:px-0 grid grid-cols-2 gap-1 md:gap-1.5 md:grid-cols-3 lg:grid-cols-5 lg:gap-2 mt-2 md:mt-3 overflow-hidden';

const GRID_LAYOUTS = {
  default: 'w-screen max-w-[100vw] ml-[calc(50%-50vw)] px-1.5 md:w-auto md:max-w-full md:ml-0 md:px-0 grid grid-cols-2 gap-1 md:gap-1.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 lg:gap-2 mt-2 md:mt-3 overflow-hidden',
  justListed: HOME_RAIL_GRID,
  homeRail: HOME_RAIL_GRID,
} as const;

export interface ProductGridProps {
  products: Product[];
  /** How many leading cards load eagerly with high fetch priority. */
  priorityCount?: number;
  layout?: keyof typeof GRID_LAYOUTS;
}

export default function ProductGrid({ products, priorityCount = 6, layout = 'default' }: ProductGridProps) {
  const { canSell } = useUserPermissions();

  if (!products || products.length === 0) {
    return <EmptyState 
      icon={<Package className="h-12 w-12 text-muted-foreground" />}
      title="No Products Found"
      description="Try adjusting your search or filters to find what you're looking for."
    >
        {canSell && (
          <Button asChild className="mt-6">
              <Link href="/sell/create">
                  <Upload className="h-4 w-4 mr-2" />
                  List an Item
              </Link>
          </Button>
        )}
    </EmptyState>;
  }

  return (
    <div
      className={GRID_LAYOUTS[layout]}
    >
      {products.map((product, index) => {
        const itemClass = homeRailItemClassName(index, layout);
        const hideBuyNow = layout === 'homeRail';
        const card = <ProductCard product={product} priority={index < priorityCount} hideBuyNow={hideBuyNow} />;
        if (!itemClass) {
          return <ProductCard key={product.id} product={product} priority={index < priorityCount} hideBuyNow={hideBuyNow} />;
        }
        return (
          <div key={product.id} className={itemClass}>
            {card}
          </div>
        );
      })}
    </div>
  );
}
