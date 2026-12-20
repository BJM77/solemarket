'use client';

import type React from 'react';

import { TierOfferBadge } from '@/components/products/TierOfferBadge';
import { getProductUrl } from '@/lib/utils/url';
import { resolveSellerName } from '@/lib/utils/seller-name';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ShieldCheck, TrendingUp, MapPin, Star, Tag } from 'lucide-react';
import Link from 'next/link';
import { cn } from "@/lib/utils/ui";
import { formatPrice } from "@/lib/utils/format";
import { listingHeadingRows } from "@/lib/utils/listing-detail-title";
import type { Product, UserProfile } from '@/lib/types';
import type { Timestamp } from 'firebase/firestore';
import { calculateDutchAuctionPrice } from '@/lib/pricing';
import { Lock } from 'lucide-react';
import { BusinessSellerNote, SuperSellerBadge, isSuperSeller } from '@/components/products/SuperSellerBadge';
import { SellerTrustStrip } from '@/components/trust/SellerTrustStrip';
import { useRouter } from 'next/navigation';

interface ProductHeaderInfoProps {
    product: Product;
    seller: UserProfile | null;
    recentViews?: number;
    className?: string;
    user?: any;
    /** Only one rendered header should be the page H1 (mobile and desktop both render this). */
    headingAs?: 'h1' | 'h2';
    /** Optional small controls shown next to the title (e.g. admin edit/delete icons). */
    titleActions?: React.ReactNode;
    /** Small manage buttons shown inline beside the price (admins / listing owner only). */
    priceActions?: React.ReactNode;
    /** Phone layout: title is shown above the photo, payment terms sit beside the price and the seller strip is hidden. */
    mobileLayout?: boolean;
}

export function ProductHeaderInfo({ product, seller, recentViews = 0, className, user, headingAs = 'h1', titleActions, priceActions, mobileLayout = false }: ProductHeaderInfoProps) {
    const Heading = headingAs;
    const router = useRouter();
    // Rows are the listing title split in two, so the H1 text matches the page title.
    const { row1, row2 } = listingHeadingRows(product);
    return (
        <div className={cn(mobileLayout ? "space-y-3" : "space-y-4", className)}>
            {/* Seller Badge & Social Proof (only rendered when there is something to show) */}
            {(seller?.isVerified || isSuperSeller(seller) || isSuperSeller(product) || recentViews > 5) && (
            <div className="flex flex-wrap items-center gap-3">
                {(isSuperSeller(seller) || isSuperSeller(product)) && <SuperSellerBadge />}
                {seller?.isVerified && (
                    <div className="flex items-center gap-2">
                        <ShieldCheck className="text-primary h-5 w-5 fill-primary/10" />
                        <span className="text-xs font-bold text-primary uppercase tracking-widest">Verified Seller</span>
                    </div>
                )}
                {recentViews > 5 && (
                    <div className="flex items-center gap-2 bg-orange-50 dark:bg-orange-950/30 px-3 py-1 rounded-full border border-orange-100 dark:border-orange-900/50 animation-pulse-subtle">
                        <TrendingUp className="h-3.5 w-3.5 text-orange-700 dark:text-orange-700" />
                        <span className="text-xs font-bold text-orange-700 dark:text-orange-300">
                            {recentViews} people viewed this
                        </span>
                    </div>
                )}
            </div>
            )}

            {!mobileLayout && (
            <div className="flex items-start gap-2 min-w-0">
                <Heading
                    className="flex min-w-0 flex-1 flex-col gap-1.5 text-base font-extrabold leading-normal tracking-normal text-gray-900 dark:text-white"
                    data-testid="desktop-listing-title"
                >
                    <span className="text-2xl md:text-3xl font-extrabold leading-snug tracking-normal break-words">
                        {row1}
                    </span>
                    {row2 ? ' ' : null}
                    {row2 ? (
                        <span className="text-lg md:text-xl font-semibold leading-snug tracking-normal text-gray-600 dark:text-gray-300 break-words">
                            {row2}
                        </span>
                    ) : null}
                </Heading>
                {titleActions ? (
                    <div className="flex shrink-0 items-center self-start justify-end" data-testid="listing-title-actions">
                        {titleActions}
                    </div>
                ) : null}
            </div>
            )}
            {(isSuperSeller(seller) || isSuperSeller(product)) && (
              <BusinessSellerNote />
            )}

            <div className="flex flex-col gap-3">
                <div className="flex items-center gap-4 flex-wrap">
                    {product.isDutchAuction ? (
                        user ? (
                            <div className="flex flex-col">
                                <span className="text-3xl md:text-4xl font-black text-orange-700 dark:text-orange-700">
                                    ${formatPrice(calculateDutchAuctionPrice(
                                        product.price,
                                        product.dutchAuctionDropAmount || 0,
                                        product.dutchAuctionIntervalHours || 1,
                                        product.dutchAuctionFloorPrice || 0,
                                        product.dutchAuctionStartTime || product.createdAt
                                    ))}
                                </span>
                                <span className="text-xs text-orange-700/70 dark:text-orange-700/70 font-bold uppercase tracking-wider">
                                    Current Live Price (Dutch Auction)
                                </span>
                            </div>
                        ) : (
                            <Button 
                                onClick={() => router.push(`/sign-in?redirect=${encodeURIComponent(getProductUrl(product))}`)}
                                className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold h-12 rounded-xl shadow-lg shadow-orange-600/20"
                            >
                                <Lock className="h-4 w-4 mr-2" /> Sign In to View Live Price
                            </Button>
                        )
                    ) : (
                        <span className="text-3xl md:text-4xl font-black text-primary">
                            ${formatPrice(product.price)}
                        </span>
                    )}
                    
                    {product.isNegotiable && !product.isDutchAuction && (
                        <Badge variant="outline" className="text-primary border-primary">Negotiable</Badge>
                    )}
                    {mobileLayout && (
                        <span className="flex items-center gap-1 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full" data-testid="price-payment-terms">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {seller?.payIdReady ? 'PayID or Cash Pickup' : 'Cash on Pickup'}
                        </span>
                    )}
                    {priceActions}

                {/* Key fact chips sit beside the price */}
                <div className="hidden md:flex flex-wrap items-center gap-1.5 min-w-0" data-testid="product-fact-chips">
                    {product.condition && (
                        <Badge variant="outline" className={cn(
                            "text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 shrink-0",
                            product.condition.toLowerCase().includes('mint') ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                            product.condition.toLowerCase().includes('excellent') ? 'bg-orange-50 text-orange-700 border-orange-200' :
                            product.condition.toLowerCase().includes('good') || product.condition.toLowerCase().includes('played') ? 'bg-amber-50 text-amber-700 border-amber-200' :
                            product.condition.toLowerCase().includes('fair') || product.condition.toLowerCase().includes('poor') || product.condition.toLowerCase().includes('damaged') ? 'bg-rose-50 text-rose-700 border-rose-200' :
                            'bg-orange-50 text-orange-700 border-orange-200'
                        )}>
                            {product.condition}
                        </Badge>
                    )}
                    {product.gradingCompany && product.gradingCompany !== 'Raw' ? (
                        <Badge variant="secondary" className="text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-0.5">
                            {product.gradingCompany} {product.grade || 'Graded'}
                        </Badge>
                    ) : product.category === 'Collector Cards' ? (
                        <Badge variant="secondary" className="text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5">
                            Raw Card
                        </Badge>
                    ) : null}
                    {(product.brand || product.manufacturer) && (
                        <Badge variant="secondary" className="text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5">
                            {product.brand || product.manufacturer}
                        </Badge>
                    )}
                    {(product as any).set && (
                        <Badge variant="secondary" className="text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5">
                            {(product as any).set}
                        </Badge>
                    )}
                    {product.year && (
                        <Badge variant="secondary" className="text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5">
                            {product.year}
                        </Badge>
                    )}
                    {product.cardNumber && (
                        <Badge variant="secondary" className="text-[11px] font-mono font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5">
                            #{String(product.cardNumber).replace(/^#/, '')}
                        </Badge>
                    )}
                    {product.size && (
                        <Badge variant="secondary" className="text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5">
                            Size {product.size}
                        </Badge>
                    )}
                </div>
                </div>

                {/* Trust Signals Strip Near Price */}
                {!mobileLayout && (
                <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 px-3 py-2 rounded-xl" data-testid="trust-signals-strip">
                    <Link href={`/seller/${product.sellerId}`} className="flex items-center gap-1 hover:text-primary transition-colors">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        <span className="font-bold text-slate-900 dark:text-white">
                            {seller?.rating != null ? Number(seller.rating).toFixed(1) : 'New Seller'}
                        </span>
                        <span className="text-slate-500">
                            ({resolveSellerName(seller, product.sellerName)})
                        </span>
                    </Link>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-primary" />
                        {seller?.location || 'Australia'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {seller?.payIdReady ? 'PayID or Cash Pickup' : 'Cash on Pickup'}
                    </span>
                </div>
                <SellerTrustStrip
                    emailVerified={Boolean((seller as any)?.emailVerified)}
                    phoneVerified={Boolean((seller as any)?.phoneVerified)}
                    idVerified={Boolean(seller?.isVerified)}
                    completedSalesCount={Number((seller as any)?.totalSales ?? (product as any)?.sellerCompletedSales ?? 0)}
                    exifVerified={Boolean((product as any)?.exifVerified)}
                    memberSince={(seller as any)?.createdAt ?? null}
                />
                </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <TierOfferBadge tier={product.multiCardTier} category={product.category} sellerId={product.sellerId} />
                </div>
                {product.multibuyEnabled && product.multibuyTiers && product.multibuyTiers.length > 0 && (
                    <div className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 mt-1">
                        <div className="flex items-center gap-2 mb-2.5">
                            <Tag className="h-4 w-4 text-orange-700" />
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                Seller Multibuy Discount
                            </span>
                            {product.multiCardTier && (
                                <span className={cn(
                                    "text-[9px] font-black uppercase px-2 py-0.5 rounded ml-auto border",
                                    product.multiCardTier === 'bronze' ? 'bg-orange-500/10 text-orange-700 border-orange-500/20' :
                                    product.multiCardTier === 'silver' ? 'bg-slate-500/10 text-muted-foreground border-slate-500/20' :
                                    product.multiCardTier === 'gold' ? 'bg-yellow-500/10 text-yellow-700 border-yellow-500/20' :
                                    'bg-orange-500/10 text-orange-700 border-orange-500/20'
                                )}>
                                    {product.multiCardTier}
                                </span>
                            )}
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            {product.multibuyTiers
                                .sort((a, b) => a.minQuantity - b.minQuantity)
                                .map((tier, idx) => (
                                    <div 
                                        key={idx} 
                                        className="bg-white dark:bg-slate-950 border border-slate-100 dark:border-slate-800/80 rounded-xl p-2 flex flex-col items-center justify-center text-center shadow-sm"
                                    >
                                        <span className="text-[8px] sm:text-[9px] font-bold text-muted-foreground dark:text-slate-500 uppercase tracking-wider">Buy {tier.minQuantity}+</span>
                                        <span className="text-xs sm:text-sm font-black text-orange-700 dark:text-orange-700 mt-0.5">{tier.discountPercent}% Off</span>
                                    </div>
                                ))
                            }
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-2.5 font-medium leading-relaxed">
                            💡 Mix & match with other eligible items from <b>{resolveSellerName(seller, product.sellerName)}</b> in <b>{product.category}</b>.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}
