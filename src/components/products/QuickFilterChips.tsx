'use client';

import React from 'react';
import { cn } from "@/lib/utils/ui";
import { X } from 'lucide-react';
import type { ProductSearchParams } from '@/lib/types';
import type { FilterAvailability } from '@/lib/filters/availability';
import { visibleOptions, visiblePriceChips } from '@/lib/filters/availability';
import { mergeOptions } from '@/lib/filters/derived-options';
import { QUICK_BRANDS, QUICK_SIZES, QUICK_TIERS } from '@/lib/filters/options';
import { facetCategory, normalizeSize } from '@/lib/filters/params';

/** Derived brands shown as quick chips (the full list is in the filter panel). */
const MAX_EXTRA_QUICK_BRANDS = 4;

interface QuickFilterChipsProps {
    currentFilters: Partial<ProductSearchParams>;
    onFilterChange: (keyOrChanges: string | Record<string, any>, value?: any) => void;
    targetCategory?: string;
    className?: string;
    /** Live options for this section; omit or pass null to keep the static lists. */
    availability?: FilterAvailability | null;
}

export function QuickFilterChips({
    currentFilters,
    onFilterChange,
    targetCategory,
    className,
    availability,
}: QuickFilterChipsProps) {
    const isSneakers = facetCategory(targetCategory) === 'sneakers';
    const showTierChips = !isSneakers;
    const currentSizes = ((currentFilters.sizes as string[]) || []).map(normalizeSize);
    const currentTiers = (currentFilters.multiCardTiers as string[]) || [];
    const currentSubCategory = currentFilters.subCategory as string;
    const currentBrand = currentFilters.brand as string;
    const currentPriceRange = currentFilters.priceRange as [number, number];

    // Quick chips: the curated brands, then up to a few brands built from live listings.
    const brands = visibleOptions(
        mergeOptions(QUICK_BRANDS, availability?.extras?.brands?.slice(0, MAX_EXTRA_QUICK_BRANDS)),
        availability?.brands,
        [currentSubCategory, currentBrand].filter(Boolean) as string[],
    );
    const sizes = visibleOptions(QUICK_SIZES, availability?.sizes, currentSizes, normalizeSize);
    const prices = visiblePriceChips(availability?.priceChips, currentPriceRange);
    const tiers = visibleOptions(
        QUICK_TIERS.map((t) => t.value),
        availability?.dealTiers,
        currentTiers,
    );
    const visibleTiers = QUICK_TIERS.filter((t) => tiers.includes(t.value));

    const toggleSize = (size: string) => {
        const isSelected = currentSizes.includes(size);
        const newSizes = isSelected
            ? currentSizes.filter(s => s !== size)
            : [...currentSizes, size];
        onFilterChange('sizes', newSizes.length > 0 ? newSizes : null);
    };

    const toggleTier = (tier: string) => {
        const isSelected = currentTiers.includes(tier);
        const newTiers = isSelected
            ? currentTiers.filter(t => t !== tier)
            : [...currentTiers, tier];
        onFilterChange('multiCardTiers', newTiers.length > 0 ? newTiers : null);
    };

    const toggleBrand = (brand: string) => {
        const isSelected = currentFilters.subCategory === brand || currentFilters.brand === brand;
        if (isSelected) {
            onFilterChange({ subCategory: null, brand: null });
        } else {
            onFilterChange({ subCategory: brand, brand: brand });
        }
    };

    const togglePrice = (range: [number, number]) => {
        const isSelected = currentPriceRange && currentPriceRange[0] === range[0] && currentPriceRange[1] === range[1];
        onFilterChange('priceRange', isSelected ? null : range);
    };

    const hasChips = (isSneakers && (brands.length > 0 || sizes.length > 0)) || prices.length > 0 || (showTierChips && visibleTiers.length > 0);
    if (!hasChips) return null;

    return (
        <div className={cn("w-full overflow-x-auto scrollbar-hide py-1", className)}>
            <div className="flex items-center gap-2 px-4 min-w-max">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mr-1">Quick Filters:</span>

                {isSneakers && brands.map(brand => {
                    const isSelected = currentSubCategory === brand || currentFilters.brand === brand;
                    return (
                        <button
                            key={brand}
                            onClick={() => toggleBrand(brand)}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                isSelected
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            {brand}
                        </button>
                    );
                })}

                {isSneakers && sizes.map(size => {
                    const isSelected = currentSizes.includes(size);
                    return (
                        <button
                            key={size}
                            onClick={() => toggleSize(size)}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                isSelected
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            US {size}
                        </button>
                    );
                })}

                {prices.map(price => {
                    const isSelected = currentPriceRange && currentPriceRange[0] === price.value[0] && currentPriceRange[1] === price.value[1];
                    return (
                        <button
                            key={price.label}
                            onClick={() => togglePrice(price.value as [number, number])}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                isSelected
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            {price.label}
                        </button>
                    );
                })}

                {showTierChips && visibleTiers.map(tier => {
                    const isSelected = currentTiers.includes(tier.value);
                    return (
                        <button
                            key={tier.value}
                            onClick={() => toggleTier(tier.value)}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle flex items-center gap-1",
                                isSelected
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            {tier.label} {isSelected && <X className="h-3 w-3 ml-0.5" />}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
