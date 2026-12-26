'use client';

import React, { useEffect, useState } from 'react';
import { cn } from "@/lib/utils/ui";
import { X, Footprints, History } from 'lucide-react';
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
    const isCards = facetCategory(targetCategory) === 'cards';
    const showTierChips = !isSneakers;
    const currentSizes = ((currentFilters.sizes as string[]) || []).map(normalizeSize);
    const currentTiers = (currentFilters.multiCardTiers as string[]) || [];
    const currentSubCategory = currentFilters.subCategory as string;
    const currentBrand = currentFilters.brand as string;
    const currentPriceRange = currentFilters.priceRange as [number, number];
    const currentGraders = (currentFilters.gradingCompanies as string[]) || [];
    const currentQ = String(currentFilters.q || '').trim().toLowerCase();
    const isSoldMode = currentFilters.status === 'sold';

    // "My Size" localStorage memory for sneakers
    const MY_SIZE_KEY = 'benched_my_shoe_size';
    const [mySize, setMySize] = useState<string>('');
    useEffect(() => {
        if (!isSneakers) return;
        try {
            const saved = localStorage.getItem(MY_SIZE_KEY);
            if (saved) setMySize(saved);
        } catch { /* ignore */ }
    }, [isSneakers]);

    const handleSetMySize = (val: string) => {
        setMySize(val);
        try {
            if (val) localStorage.setItem(MY_SIZE_KEY, val);
            else localStorage.removeItem(MY_SIZE_KEY);
        } catch { /* ignore */ }
        if (val) {
            onFilterChange('sizes', [val]);
        } else {
            onFilterChange('sizes', null);
        }
    };

    const isMySizeActive = Boolean(mySize && currentSizes.length === 1 && currentSizes[0] === mySize);
    const toggleMySize = () => {
        if (!mySize) return;
        onFilterChange('sizes', isMySizeActive ? null : [mySize]);
    };

    const toggleGradedSlabs = () => {
        const isGradedActive = currentGraders.length > 0;
        onFilterChange('gradingCompanies', isGradedActive ? null : ['PSA', 'BGS', 'SGC', 'CGC']);
    };

    const toggleCardKeyword = (kw: string) => {
        const isActive = currentQ === kw.toLowerCase();
        onFilterChange('q', isActive ? null : kw);
    };

    const toggleRecentlySold = () => {
        onFilterChange('status', isSoldMode ? null : 'sold');
    };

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

    const hasChips = true;
    if (!hasChips) return null;

    const US_SIZES = ['7', '7.5', '8', '8.5', '9', '9.5', '10', '10.5', '11', '11.5', '12', '13', '14'];

    return (
        <div className={cn("w-full overflow-x-auto scrollbar-hide py-1", className)}>
            <div className="flex items-center gap-2 px-4 min-w-max">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mr-1">Quick Filters:</span>

                {/* Sneakers: Remember My Shoe Size */}
                {isSneakers && (
                    <div className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 pl-2.5 pr-1 py-0.5">
                        <Footprints className="h-3 w-3 text-primary shrink-0" />
                        {mySize ? (
                            <button
                                type="button"
                                onClick={toggleMySize}
                                className={cn(
                                    "text-xs font-bold whitespace-nowrap px-1 rounded-full transition-colors",
                                    isMySizeActive ? "text-primary underline underline-offset-2" : "text-foreground hover:text-primary"
                                )}
                                title={isMySizeActive ? "Showing only your size (click to show all)" : `Filter to US ${mySize}`}
                            >
                                My Size: US {mySize}
                            </button>
                        ) : (
                            <span className="text-xs font-bold text-foreground whitespace-nowrap">My Size:</span>
                        )}
                        <select
                            aria-label="Set my shoe size"
                            value={mySize}
                            onChange={(e) => handleSetMySize(e.target.value)}
                            className="h-6 rounded-full bg-background border border-border/60 px-1.5 text-[11px] font-bold text-foreground focus:outline-none"
                        >
                            <option value="">Set</option>
                            {US_SIZES.map((s) => (
                                <option key={s} value={s}>US {s}</option>
                            ))}
                        </select>
                    </div>
                )}

                {/* Cards: Top 5 Collector Filter Chips */}
                {isCards && (
                    <>
                        <button
                            type="button"
                            onClick={toggleGradedSlabs}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                currentGraders.length > 0
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            Graded Slabs
                        </button>
                        <button
                            type="button"
                            onClick={() => toggleCardKeyword('Rookie')}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                currentQ === 'rookie'
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            Rookies (RC)
                        </button>
                        <button
                            type="button"
                            onClick={() => toggleCardKeyword('Auto')}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                currentQ === 'auto'
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            Autos
                        </button>
                        <button
                            type="button"
                            onClick={() => toggleCardKeyword('numbered')}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                currentQ === 'numbered'
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            Numbered /xx
                        </button>
                        <button
                            type="button"
                            onClick={() => togglePrice([0, 20])}
                            className={cn(
                                "px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                                currentPriceRange && currentPriceRange[0] === 0 && currentPriceRange[1] === 20
                                    ? "bg-primary/10 border-primary text-primary"
                                    : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                            )}
                        >
                            Under $20
                        </button>
                    </>
                )}

                {/* Recently Sold on Benched Toggle */}
                <button
                    type="button"
                    onClick={toggleRecentlySold}
                    className={cn(
                        "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold transition-all border whitespace-nowrap tap-haptic-subtle",
                        isSoldMode
                            ? "bg-emerald-600/15 border-emerald-600 text-emerald-700 dark:text-emerald-400"
                            : "bg-muted/30 border-transparent text-muted-foreground hover:border-muted-foreground/30"
                    )}
                    title="View recently sold listings on Benched for local AUD comps"
                >
                    <History className="h-3 w-3" />
                    Recently Sold
                </button>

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
