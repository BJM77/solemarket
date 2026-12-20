'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { cn } from "@/lib/utils/ui";
import { Suspense } from 'react';
import { Layers, LayoutGrid, Shirt, Footprints, Watch, ShoppingBag, Sparkles, Library } from 'lucide-react';
import type { FilterAvailability } from '@/lib/filters/availability';
import { optionIsAvailable } from '@/lib/filters/availability';

interface CategoryPillsProps {
    className?: string;
    availability?: FilterAvailability | null;
}


export function CategoryPills(props: CategoryPillsProps) {
    return (
        <Suspense fallback={null}>
            <CategoryPillsInner {...props} />
        </Suspense>
    );
}

type Pill = { name: string; href: string; facet?: 'brands' | 'subCategories'; value?: string };

function CategoryPillsInner({ className, availability }: CategoryPillsProps) {
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const currentCategory = searchParams.get('category');
    const currentSubCategory = searchParams.get('subCategory');
    const currentBrand = searchParams.get('brand');

    // Determine the context based on paths or search params
    const isPokemonContext = pathname?.includes('/pokemon');
    const isCardsContext = !isPokemonContext && (pathname?.includes('/cards') || currentCategory === 'Collector Cards' || currentCategory === 'Trading Cards');
    const isShoesContext = pathname?.includes('/shoes') || currentCategory === 'Sneakers';

    // 1. Global Pills (omit All — Browse All lives in "The Lineup"; hide cross-category pill on dedicated pages)
    const globalPills: Pill[] = [
        ...(!isCardsContext ? [{ name: 'Shoes', href: '/shoes' }] : []),
        ...(!isShoesContext ? [{ name: 'Cards', href: '/cards' }] : []),
    ];

    // 2. Contextual Pills (Relevant to the page)
    let contextualPills: Pill[] = [];

    // Base path for contextual pills to preserve current environment (admin or public)
    const isAdminPath = pathname?.includes('/admin/');
    const basePath = pathname || '/browse';

    if (isPokemonContext) {
        contextualPills = [
            { name: 'Pokémon', href: '/pokemon?subCategory=Pok%C3%A9mon' },
            { name: 'Yu-Gi-Oh!', href: '/pokemon?subCategory=Yu-Gi-Oh!' },
            { name: 'New Arrivals', href: '/pokemon?sort=createdAt-desc' },
        ];
    } else if (isCardsContext) {
        contextualPills = [
            { name: 'Basketball', href: `${basePath}?category=Collector+Cards&subCategory=Basketball+Cards`, facet: 'subCategories', value: 'Basketball Cards' },
            { name: 'Rookies', href: `${basePath}?category=Collector+Cards&subCategory=Rookies`, facet: 'subCategories', value: 'Rookies' },
            { name: 'New Arrivals', href: `${basePath}?category=Collector+Cards&sort=createdAt-desc` },
        ];
    } else if (isShoesContext || pathname === '/browse' || pathname === '/') {
        contextualPills = [
            { name: 'Jordan', href: `${basePath}?category=Sneakers&subCategory=Jordan&brand=Jordan`, facet: 'brands', value: 'Jordan' },
            { name: 'Nike', href: `${basePath}?category=Sneakers&subCategory=Nike&brand=Nike`, facet: 'brands', value: 'Nike' },
            { name: 'Adidas', href: `${basePath}?category=Sneakers&subCategory=Adidas&brand=Adidas`, facet: 'brands', value: 'Adidas' },
            { name: 'Yeezy', href: `${basePath}?category=Sneakers&subCategory=Yeezy&brand=Yeezy`, facet: 'brands', value: 'Yeezy' },
            { name: 'New Arrivals', href: `${basePath}?category=Sneakers&sort=createdAt-desc` },
        ];
    }

    const allPills = [...globalPills, ...contextualPills].filter((pill) => {
        if (!('facet' in pill) || !pill.facet || !pill.value) return true;
        const selected = currentSubCategory === pill.value || currentBrand === pill.value;
        if (selected) return true;
        const list = availability?.[pill.facet as keyof FilterAvailability];
        return optionIsAvailable(list as string[] | null | undefined, pill.value);
    });

    return (
        <div className={cn("w-full overflow-x-auto scrollbar-hide py-2", className)}>
            <div className="flex items-center gap-2 px-4 min-w-max">
                {allPills.map((cat) => {
                    // Active Logic
                    let isActive = false;
                    
                    if (cat.name === 'All') {
                        isActive = pathname === '/browse' && !currentCategory;
                    } else if (cat.name === 'Shoes') {
                        isActive = pathname === '/shoes' || currentCategory === 'Sneakers';
                    } else if (cat.name === 'Cards') {
                        isActive = pathname === '/cards' || currentCategory === 'Collector Cards' || currentCategory === 'Trading Cards';
                    } else {
                        // Subcategory active logic
                        const sp = new URLSearchParams(cat.href.split('?')[1] || '');
                        const catSub = sp.get('subCategory');
                        const catSort = sp.get('sort');

                        if (catSub && currentSubCategory === catSub) {
                            isActive = true;
                        } else if (catSort && searchParams.get('sort') === catSort) {
                            isActive = true;
                        }
                    }

                    return (
                        <Link
                            key={cat.name}
                            href={cat.href}
                            rel={cat.href.includes('?') ? 'nofollow' : undefined}
                            className={cn(
                                "flex items-center justify-center px-4 py-1.5 rounded-full text-sm font-bold uppercase tracking-wider transition-all border",
                                isActive
                                    ? "bg-primary text-primary-foreground border-primary shadow-lg shadow-primary/20"
                                    : "bg-muted/60 border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                                "active:scale-95 whitespace-nowrap"
                            )}
                        >
                            {cat.name}
                        </Link>
                    );
                })}
            </div>
        </div>
    );
}
