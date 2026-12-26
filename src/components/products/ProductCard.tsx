'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Product } from '@/lib/types';
import { cn } from "@/lib/utils/ui";;
import { Badge } from '../ui/badge';
import { SuperSellerBadge, isSuperSeller } from '@/components/products/SuperSellerBadge';
import { AdminCardGradeModal } from '@/components/admin/AdminCardGradeModal';
import { AdminShoeCheckModal } from '@/components/admin/AdminShoeCheckModal';
import { cartHoldId, isOnCheckoutHold, isReservedForBuyer } from '@/lib/checkout/holds';
import { Button } from '../ui/button';
import { ShoppingCart, Eye, Trash2, Loader2, Clock, Users, Edit, MoreHorizontal, ShieldCheck, RefreshCw, RotateCw, Maximize2, Shield, TrendingUp, Coins, Package, Search, ExternalLink, Sparkles, BadgeCheck, Tag, Heart } from 'lucide-react';
import dynamic from 'next/dynamic';
// Admin-only and on-demand dialogs are split out of the listing grid bundle.
const EbaySearchModal = dynamic(() => import('@/components/admin/EbaySearchModal').then((m) => m.EbaySearchModal), { ssr: false });
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCartActions } from '@/context/CartContext';
import { useToast } from '@/hooks/use-toast';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { formatDistanceToNow } from 'date-fns';
const QuickView = dynamic(() => import('./QuickView').then((m) => m.QuickView), { ssr: false });
import { useUser, useDoc, useFirebaseRef } from '@/firebase';
import { loadFirebase, getIdTokenLazy as getCurrentUserIdToken } from '@/lib/firebase/lazy';
import { deleteProductByAdmin, renewProductByAdmin } from '@/app/actions/admin/admin';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useViewedProducts } from '@/context/ViewedProductsContext';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { formatPrice, formatRelativeTime } from "@/lib/utils/format";
import { getProductUrl } from "@/lib/utils/url";

const ProductImageLightbox = dynamic(() => import('./ProductImageLightbox').then((m) => m.ProductImageLightbox), { ssr: false });
import { updateProductPrice } from '@/app/actions/marketplace/product-updates';
import { toggleProductHold } from '@/app/actions/admin/admin';
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Check, X as XIcon } from "lucide-react";
import { SmartImage } from './SmartImage';
import { productCoverStyle } from '@/lib/images/focal-point';
import { isCardCategory } from '@/lib/constants/marketplace';
import { shortListingTitle, formatShoeSizeBadge } from '@/lib/utils/short-listing-title';
import { isCoinListing } from '@/lib/coin-listings';
import { coinTileBadge, coinTileTitle } from '@/lib/coins/display';
import { formatBundleTierBadge, isBundleTier, TIER_TOOLTIP } from '@/lib/tier-bundles';
import { MultiDealSelectionModal } from '@/components/products/MultiDealSelectionModal';
import { useListingOwnerActions, ListingOwnerEditButton, ListingOwnerDeleteButton, ListingOwnerDeleteDialog } from '@/components/products/ListingOwnerActions';
import { getSellerMultibuyEligibleItems } from '@/app/actions/marketplace/multibuy-items';
import { useAdminShowAllViews } from '@/hooks/use-admin-show-all-views';




function PhotoCornerBadge({ text }: { text: string }) {
  return (
    <span className="bg-black/70 text-white text-[9px] sm:text-[11px] font-black px-1.5 sm:px-2 py-0.5 rounded shadow-md pointer-events-none uppercase tracking-tight">
      {text}
    </span>
  );
}

interface ProductCardProps {
  product: Product;
  viewMode?: 'grid' | 'list' | 'compact' | 'montage';
  isAdmin?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onOpenPriceAssistant?: (product: Product) => void;
  priority?: boolean;
  hideBuyNow?: boolean;
}

export default function ProductCard({
  product,
  viewMode = 'grid',
  isAdmin = false,
  selectable = false,
  selected = false,
  onToggleSelect,
  onOpenPriceAssistant,
  priority = false,
  hideBuyNow = false
}: ProductCardProps) {
  const router = useRouter();
  // Actions only: cart contents changing (e.g. restored on load) must not re-render every card.
  const { addItem } = useCartActions();
  const { toast } = useToast();
  const { user } = useUser();
  const [isDeleting, setIsDeleting] = useState(false);
  const isCardItem = isCardCategory(product.category);
  const photoCount = Array.isArray(product.imageUrls) ? product.imageUrls.filter(Boolean).length : 0;
  const hasMultiplePhotos = photoCount > 1;
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  // Keep index valid if product updates
  const safeImageIndex = hasMultiplePhotos ? activeImageIndex % (isCardItem ? Math.min(2, photoCount) : photoCount) : 0;
  const activeImageUrl = product.imageUrls?.[safeImageIndex] || product.imageUrls?.[0] || '';
  const nextImageIndex = hasMultiplePhotos
    ? (safeImageIndex + 1) % (isCardItem ? Math.min(2, photoCount) : photoCount)
    : 0;
  const isFlippedToBack = isCardItem && safeImageIndex === 1;
  const preloadNextImage = useCallback(() => {
    if (!hasMultiplePhotos) return;
    const nextUrl = product.imageUrls?.[nextImageIndex];
    if (!nextUrl) return;
    const img = new window.Image();
    img.src = nextUrl;
  }, [hasMultiplePhotos, nextImageIndex, product.imageUrls]);
  const [isDeleted, setIsDeleted] = useState(false);
  const ownerActions = useListingOwnerActions(product, () => setIsDeleted(true));
  const [isRenewing, setIsRenewing] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isGradeModalOpen, setIsGradeModalOpen] = useState(false);
  const [isMultiDealModalOpen, setIsMultiDealModalOpen] = useState(false);
  const [multiDealModalMounted, setMultiDealModalMounted] = useState(false);
  React.useEffect(() => {
    if (isMultiDealModalOpen) setMultiDealModalMounted(true);
  }, [isMultiDealModalOpen]);
  const [multiDealCandidates, setMultiDealCandidates] = useState<Product[]>([]);
  const [loadingMultiDealCandidates, setLoadingMultiDealCandidates] = useState(false);
  const { viewedProductIds } = useViewedProducts();

  // HYDRATION FIX: Use state and useEffect to avoid server/client mismatch on dates and auth state
  const [mounted, setMounted] = useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);

  // Long mouse-over (850ms) 2x floating image preview on desktop with cursor-side spinner
  const [hoverPreviewPos, setHoverPreviewPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const [hoverCursorPos, setHoverCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [hoverImgLoaded, setHoverImgLoaded] = useState(false);
  const hoverOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverPreloadRef = useRef<HTMLImageElement | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const clearHoverTimers = () => {
    if (hoverOpenTimerRef.current) {
      clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (hoverPreloadRef.current) {
      hoverPreloadRef.current.onload = null;
      hoverPreloadRef.current.onerror = null;
      hoverPreloadRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoverTimers();
  }, []);

  const handleImageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    if (hoverCursorPos && !hoverImgLoaded) {
      setHoverCursorPos({ x: e.clientX, y: e.clientY });
    }
  };

  const handleImageMouseEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window === 'undefined' || window.innerWidth < 768) return;
    const url = activeImageUrl;
    if (!url) return;
    clearHoverTimers();
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const rect = e.currentTarget.getBoundingClientRect();
    hoverOpenTimerRef.current = setTimeout(() => {
      const maxH = window.innerHeight - 96;
      const maxWFromH = Math.floor(maxH * (5 / 7));
      const boxW = Math.max(260, Math.min(Math.round(rect.width * 2), maxWFromH, window.innerWidth - 32));
      const estH = Math.round(boxW * (7 / 5)) + 48;
      const left = Math.max(16, Math.min(window.innerWidth - boxW - 16, rect.left + rect.width / 2 - boxW / 2));
      const top = Math.max(16, Math.min(window.innerHeight - estH - 16, rect.top + rect.height / 2 - estH / 2));

      setHoverImgLoaded(false);
      setHoverPreviewPos(null);
      setHoverCursorPos({ x: lastPointerRef.current.x, y: lastPointerRef.current.y });

      const preloader = new window.Image();
      hoverPreloadRef.current = preloader;
      preloader.onload = () => {
        if (hoverPreloadRef.current !== preloader) return;
        setHoverCursorPos(null);
        setHoverImgLoaded(true);
        setHoverPreviewPos({ left, top, width: boxW });
      };
      preloader.onerror = () => {
        if (hoverPreloadRef.current !== preloader) return;
        setHoverCursorPos(null);
        setHoverPreviewPos(null);
      };
      preloader.src = url;
      if (preloader.complete && preloader.naturalWidth > 0) {
        setHoverCursorPos(null);
        setHoverImgLoaded(true);
        setHoverPreviewPos({ left, top, width: boxW });
      }
    }, 850);
  };

  const handleImagePointerDown = () => {
    clearHoverTimers();
    setHoverCursorPos(null);
    setHoverPreviewPos(null);
  };

  const handleImageMouseLeave = () => {
    clearHoverTimers();
    setHoverCursorPos(null);
    hoverCloseTimerRef.current = setTimeout(() => {
      setHoverPreviewPos(null);
    }, 80);
  };

  const handlePreviewBoxEnter = () => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const handlePreviewBoxLeave = () => {
    clearHoverTimers();
    setHoverPreviewPos(null);
  };

  const hasViewed = mounted && viewedProductIds.includes(product.id);

  // Favorite Logic
  const favoriteQuery = useFirebaseRef(({ db, fs: { doc } }) => {
    if (!user?.uid) return null;
    return doc(db, 'users', user.uid, 'favorites', product.id);
  }, [user?.uid, product.id]);

  const { data: favorite } = useDoc<any>(favoriteQuery);
  const isFavorited = !!favorite;

  // Price Editing State
  const [isEditingPrice, setIsEditingPrice] = useState(false);
  const [editedPrice, setEditedPrice] = useState(product.price.toString());
  const [isSavingPrice, setIsSavingPrice] = useState(false);

  const handleFavoriteToggle = React.useCallback(async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!user) {
      toast({
        title: "Sign in required",
        description: "Please sign in to save favorites.",
        variant: "destructive"
      });
      router.push('/sign-in');
      return;
    }

    if (!favoriteQuery) return;

    try {
      const { fs: { setDoc, deleteDoc } } = await loadFirebase();
      if (isFavorited) {
        await deleteDoc(favoriteQuery);
        toast({ title: "Removed from favorites" });
      } else {
        await setDoc(favoriteQuery, {
          id: product.id,
          title: product.title,
          price: product.price,
          image: product.imageUrls?.[0] || '',
          category: product.category,
          addedAt: new Date()
        });
        toast({ title: "Added to favorites" });
      }
    } catch (error) {
      console.error("Error updating favorite:", error);
      toast({ title: "Error", description: "Could not update favorites", variant: "destructive" });
    }
  }, [user, favoriteQuery, isFavorited, product.id, product.title, product.price, product.imageUrls, product.category, toast, router]);

  const handlePriceSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isAdmin) return;



    const newPrice = parseFloat(editedPrice);
    if (isNaN(newPrice) || newPrice < 0) {
      toast({ title: "Invalid Price", variant: "destructive" });
      return;
    }

    setIsSavingPrice(true);
    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) throw new Error("Auth required");
      const result = await updateProductPrice(product.id, newPrice, idToken);
      if (result.success) {
        toast({ title: "Price Updated" });
        setIsEditingPrice(false);
        product.price = newPrice; // Optimistic update
      } else {
        throw new Error(result.error);
      }
    } catch (error: any) {
      toast({ title: "Update Failed", description: error.message, variant: "destructive" });
    } finally {
      setIsSavingPrice(false);
    }
  };

  const DealIndicator = ({ className }: { className?: string }) => {
    if (!product.marketValue || product.isUntimed) return null;
    const diff = product.marketValue - product.price;
    const percentDiff = Math.round((Math.abs(diff) / product.marketValue) * 100);
    
    if (percentDiff < 5) return null;

    if (diff > 0) {
      return (
        <Badge variant="outline" className={cn("bg-emerald-500/10 text-emerald-700 border-emerald-500/20 text-[9px] sm:text-[10px] uppercase font-black px-1.5 py-0.5 whitespace-nowrap", className)}>
          Great Deal
        </Badge>
      );
    } else {
      return (
        <Badge variant="outline" className={cn("bg-red-500/10 text-red-600 border-red-500/20 text-[9px] sm:text-[10px] uppercase font-black px-1.5 py-0.5 whitespace-nowrap", className)}>
          +{percentDiff}% Mkt
        </Badge>
      );
    }
  };

  const PriceDisplay = () => {
    if (isEditingPrice) {
      return (
        <form onSubmit={handlePriceSave} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1">
          <Input
            type="number"
            value={editedPrice}
            onChange={(e) => setEditedPrice(e.target.value)}
            className="h-7 w-20 px-1 py-0 text-sm"
            autoFocus
          />
          <Button size="icon" variant="ghost" className="h-7 w-7 text-green-600" type="submit" aria-label="Save price" disabled={isSavingPrice}>
            {isSavingPrice ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-4 w-4" />}
          </Button>
          <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => setIsEditingPrice(false)} aria-label="Cancel price edit">
            <XIcon className="h-4 w-4" />
          </Button>
        </form>
      );
    }

    if (product.isUntimed) {
      return (
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-orange-700 bg-orange-500/10 px-2 py-0.5 rounded uppercase tracking-wider border border-orange-500/20">
            Make Offer
          </span>
          {(isAdmin || isSuperAdmin) && (
            <div
              className={cn("flex items-center gap-2 opacity-50 text-xs", isAdmin && "cursor-pointer hover:bg-muted/50 p-1 rounded")}
              onClick={(e) => {
                if (isAdmin) {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsEditingPrice(true);
                }
              }}
            >
              <span data-testid="product-price">${formatPrice(product.price)}</span>
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className={cn("flex items-center gap-2", isAdmin && "cursor-pointer hover:bg-muted/50 p-1 rounded")}
        onClick={(e) => {
          if (isAdmin) {
            e.preventDefault();
            e.stopPropagation();
            setIsEditingPrice(true);
          }
        }}
        title={isAdmin ? "Click to edit price" : undefined}
      >
        <span data-testid="product-price">${formatPrice(product.price)}</span>
        {isAdmin && <Edit className="h-3 w-3 opacity-20" />}
        {isSuperAdmin && onOpenPriceAssistant && (
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6 ml-1 text-orange-700 hover:text-orange-700 hover:bg-orange-50 relative z-30"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpenPriceAssistant(product);
            }}
            title="Open eBay Sold Items"
          >
            <TrendingUp className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    );
  };


  // Super admin check
  const isSuperAdmin = mounted && ((user?.uid && SUPER_ADMIN_UIDS.includes(user.uid)) || (user?.email && SUPER_ADMIN_EMAILS.includes(user.email.toLowerCase())));
  const { showAllViews } = useAdminShowAllViews();
  const isOwner = mounted && Boolean(user?.uid && product.sellerId === user.uid);
  const showViewsPill = isOwner || (isSuperAdmin && showAllViews);
  const viewCount = Number(product.views ?? product.uniqueViews ?? 0);

  const handleAddToCart = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    addItem(product);
    toast({
      title: 'Added to Cart!',
      description: `${product.title} is now in your cart.`,
    });
  };

  // Buy Now straight from the listing grid: same rules as the product page's Buy Now,
  // but skips the listing page and goes to checkout.
  const buyerId = user?.uid;
  // Time-dependent, so only after mount (avoids a hydration mismatch).
  const onCheckoutHold = mounted && isOnCheckoutHold(product as any, undefined, cartHoldId(user?.uid));
  // Seller-accepted request: "Reserved" (no timer). Older 30-minute holds: "On hold".
  const holdLabel = onCheckoutHold && isReservedForBuyer(product as any, undefined, cartHoldId(user?.uid)) ? 'Reserved' : 'On hold';
  const canBuyNow =
    !onCheckoutHold &&
    !selectable &&
    !isAdmin &&
    product.status === 'available' &&
    !product.isDraft &&
    !product.isUntimed &&
    !product.isReverseBidding &&
    (product.quantity ?? 1) > 0 &&
    (!mounted || !buyerId || buyerId !== product.sellerId);

  const handleBuyNow = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (product.externalUrl) {
      let url = product.externalUrl.trim();
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    if (!user) {
      // Guest checkout opens on the listing page.
      router.push(`${getProductUrl(product)}?buy=1`);
      return;
    }

    // Established buyers/sellers and staff bypass the email check, matching the product page.
    const role = (user as any).role;
    const isExempt = ['admin', 'superadmin', 'buyer', 'seller'].includes(role);
    if (!isExempt && !(user as any).emailVerified) {
      toast({
        title: 'Email Verification Required',
        description: 'Please verify your email address to buy items.',
        variant: 'destructive',
      });
      router.push('/verify');
      return;
    }

    addItem(product, 1);

    // If item is part of a multi deal, open the MultiDealSelectionModal
    const isMultiDeal = !!(product.multiCardTier || product.multibuyEnabled);
    if (isMultiDeal && product.sellerId) {
      setLoadingMultiDealCandidates(true);
      setIsMultiDealModalOpen(true);
      getSellerMultibuyEligibleItems({
        sellerId: product.sellerId,
        currentProductId: product.id,
        tier: product.multiCardTier,
      })
        .then((res) => {
          setMultiDealCandidates(res.products);
        })
        .catch(() => setMultiDealCandidates([]))
        .finally(() => setLoadingMultiDealCandidates(false));
      return;
    }

    toast({
      title: 'Added to Cart!',
      description: `${product.title} is in your cart. Heading to checkout...`,
    });
    router.push('/checkout');
  };

  const handleDelete = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isSuperAdmin && !isAdmin) return;
    setIsDeleting(true);

    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) throw new Error("Authentication session expired.");

      const result = await deleteProductByAdmin(product.id, idToken);

      if (!result.success) {
        throw new Error(result.error);
      }

      toast({
        title: "Product Deleted",
        description: result.message,
      });
      setIsDeleted(true); // Visually remove the card

    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Deletion Failed",
        description: error.message || "An error occurred.",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRenew = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isSuperAdmin && !isAdmin) return;
    setIsRenewing(true);

    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) throw new Error("Authentication session expired.");

      const result = await renewProductByAdmin(product.id, idToken);

      if (!result.success) {
        throw new Error(result.error);
      }

      toast({
        title: "Listing Renewed",
        description: result.message,
      });

      router.refresh();
      // Force a soft refresh to show the updated date internally if needed, 
      // though user said keep it hidden.
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Renewal Failed",
        description: error.message || "An error occurred.",
      });
    } finally {
      setIsRenewing(false);
    }
  };

  const [isApproving, setIsApproving] = useState(false);

  const handleApprove = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isSuperAdmin && !isAdmin) return;
    setIsApproving(true);

    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) throw new Error("Authentication session expired.");

      const { approveProductByAdmin } = await import('@/app/actions/admin/admin');
      const result = await approveProductByAdmin(product.id, idToken);

      if (!result.success) throw new Error(result.error);

      toast({
        title: "Product Approved",
        description: result.message,
      });

      router.refresh();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Approval Failed",
        description: error.message,
      });
    } finally {
      setIsApproving(false);
    }
  };

  const handleToggleHold = async () => {
    if (!isAdmin) return;

    // If currently on hold, we are releasing it.
    // If available, we are placing on hold (requires reason).
    const isOnHold = product.status === 'on_hold';
    let reason = '';

    if (!isOnHold) {
      reason = window.prompt("Reason for placing on hold (Fraud, Wrong Product, etc.):") || '';
      if (!reason) return; // Cancelled
    }

    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) return;

      const result = await toggleProductHold(product.id, !isOnHold, reason, idToken);

      toast({
        title: result.success ? "Success" : "Error",
        description: result.success ? result.message : result.error,
        variant: result.success ? "default" : "destructive"
      });

      if (result.success) {
        router.refresh();
      }
    } catch (e) {
      toast({ title: "Error", description: "Failed to update hold status", variant: "destructive" });
    }
  };


  const getFormattedDate = formatRelativeTime;
  // One square frame for every category so mixed homepage/grid rows stay even.
  // Images use object-cover object-center (via SmartImage) so every tile fills the square.
  const imageAspectRatio = 'aspect-square';
  // Benched Coins tiles: "2023 $2 ..." titles and a slab grade or bullion weight/metal in the corner.
  const isCoin = isCoinListing(product);
  const shoeSizeBadge = isCoin ? coinTileBadge(product as any) : !isCardCategory(product.category) ? formatShoeSizeBadge(product.size) : null;
  const shoeConditionBadge = !isCoin && !isCardCategory(product.category) ? (() => {
    const cond = String(product.condition || '').toLowerCase();
    const text = `${product.title || ''} ${product.description || ''}`.toLowerCase();
    const parts: string[] = [];
    if (cond.includes('deadstock') || cond === 'new' || cond === 'brand new') parts.push('DS');
    else if (cond.includes('vnds') || cond === 'mint' || cond === 'near mint' || cond === 'excellent') parts.push('VNDS');
    if ((product as any).hasOriginalBox === true || /\bog box\b/.test(text)) parts.push('OG Box');
    else if ((product as any).hasOriginalBox === false || /\bno box\b/.test(text)) parts.push('No Box');
    return parts.length > 0 ? parts.join(' · ') : null;
  })() : null;
  const bundleTierBadge = formatBundleTierBadge(product.multiCardTier);
  const tileTitle = isCoin ? coinTileTitle(product as any) : shortListingTitle(product);
  const getEbayQuery = () => {
    const parts = [];
    const title = product.title || '';
    const year = product.year?.toString() || '';
    const manufacturer = product.brand || product.manufacturer || '';

    if (year && !title.startsWith(year)) {
      parts.push(year);
    }

    if (manufacturer && !title.toLowerCase().includes(manufacturer.toLowerCase())) {
      parts.push(manufacturer);
    }

    parts.push(title);
    return parts.join(' ');
  };

  const isNewArrival = () => {
    if (!product.createdAt) return false;
    const now = new Date();
    const threshold = 48 * 60 * 60 * 1000; // 48 hours for "Just In"

    let d: Date;
    // @ts-ignore
    if (product.createdAt.toDate) d = product.createdAt.toDate();
    // @ts-ignore
    else if (product.createdAt.seconds) d = new Date(product.createdAt.seconds * 1000);
    else d = new Date(product.createdAt as any);

    if (isNaN(d.getTime())) return false;
    return (now.getTime() - d.getTime()) < threshold;
  };



  if (isDeleted) {
    return null; // Don't render the card if it has been deleted
  }

  if (viewMode === 'compact') {
    return (
      <>
      <div className="group relative flex items-center justify-between border-b border-gray-100 dark:border-white/5 py-2 px-3 hover:bg-gray-50 dark:hover:bg-white/5 transition-colors">
        {!selectable && (
          <Link
            href={getProductUrl(product)}
            className="absolute inset-0 z-0"
            title={product.title}
          >
            <span className="sr-only">View {product.title}</span>
          </Link>
        )}
        <div className="relative z-10 flex items-center gap-3 overflow-hidden pointer-events-none">
          {product.status === 'sold' && (
            <Badge variant="destructive" className="h-5 px-1.5 text-[10px] uppercase font-bold flex-shrink-0 pointer-events-auto">
              Sold
            </Badge>
          )}
          {onCheckoutHold && (
            <Badge className="h-5 px-1.5 text-[10px] uppercase font-bold flex-shrink-0 pointer-events-auto bg-amber-500 text-white">
              {holdLabel}
            </Badge>
          )}
          <span
            className="text-sm font-semibold truncate hover:text-primary transition-colors pointer-events-auto"
          >
            {product.title}
          </span>
          <span className="text-[10px] text-muted-foreground uppercase tracking-widest bg-muted/50 px-1.5 py-0.5 rounded flex-shrink-0">
            {product.category}
          </span>
          {product.grade && (
            <span className="text-[10px] font-black uppercase tracking-tighter text-emerald-700 bg-emerald-500/10 px-1.5 py-0.5 rounded flex-shrink-0 border border-emerald-500/20">
              {product.grade}
            </span>
          )}
          {bundleTierBadge && (
            <span className="text-[10px] font-black uppercase tracking-tighter text-orange-700 bg-orange-500/10 px-1.5 py-0.5 rounded flex-shrink-0 border border-orange-500/20">
              {bundleTierBadge}
            </span>
          )}
        </div>

        <div className="relative z-10 flex items-center gap-4 flex-shrink-0">
          {selectable && (
            <Checkbox checked={selected} onCheckedChange={() => onToggleSelect?.()} className="mr-2 pointer-events-auto" />
          )}
          <div className="flex items-center gap-3">
            {isAdmin && (
              <div className="flex items-center gap-1.5 pointer-events-auto" onClick={(e) => e.stopPropagation()}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-orange-700 hover:bg-orange-50"
                  onClick={handleRenew}
                  disabled={isRenewing}
                  title="Renew"
                >
                  {isRenewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
                <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-700 hover:bg-slate-100" asChild title="Edit">
                  <Link href={`/sell/create?edit=${product.id}`}>
                    <Edit className="h-4 w-4" />
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-red-600 hover:bg-red-50"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsDeleting(true); }}
                  title="Delete"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            )}
            {ownerActions.show && !isAdmin && (
              <div className="flex items-center gap-1 pointer-events-auto" onClick={(e) => e.stopPropagation()}>
                <ListingOwnerEditButton href={ownerActions.editHref} />
                <ListingOwnerDeleteButton
                  onClick={() => ownerActions.setConfirmOpen(true)}
                  isDeleting={ownerActions.isDeleting}
                />
              </div>
            )}
            {mounted && isSuperAdmin && (
              <div className="flex items-center gap-1.5 pointer-events-auto mr-2" onClick={(e) => e.stopPropagation()}>
                <EbaySearchModal
                  defaultQuery={getEbayQuery()}
                  trigger={
                    <Button variant="ghost" size="icon" className="h-9 w-9 text-orange-700 hover:bg-orange-50" title="Check eBay Prices">
                      <Search className="h-4 w-4" />
                    </Button>
                  }
                />
              </div>
            )}
            <div className="text-sm font-bold w-full text-right flex justify-end items-center gap-2 pointer-events-auto">
              <DealIndicator />
              <PriceDisplay />
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs font-bold border-primary pointer-events-auto text-primary hover:bg-primary hover:text-primary-foreground"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.push(getProductUrl(product));
              }}
            >
              Details
              <span className="sr-only"> view {product.title}</span>
            </Button>
          </div>
        </div>
      </div>
      <ListingOwnerDeleteDialog
        title={product.title}
        open={ownerActions.confirmOpen}
        onOpenChange={ownerActions.setConfirmOpen}
        onConfirm={ownerActions.handleConfirmDelete}
      />
      <AlertDialog open={isDeleting} onOpenChange={setIsDeleting}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this listing?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{product.title}&rdquo; will be removed from the site. An admin can still recover it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={(e) => { e.stopPropagation(); setIsDeleting(false); }}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
    );
  }

  if (viewMode === 'list') {
    return (
      <>
      <div className="group relative flex flex-col sm:flex-row gap-4 rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden transition-all hover:shadow-md">
        <div className={cn("relative w-full sm:w-48 flex-shrink-0 bg-white dark:bg-neutral-900", imageAspectRatio)}>
          {selectable && (
            <div className="absolute top-2 left-2 z-20">
              <Checkbox checked={selected} onCheckedChange={() => onToggleSelect?.()} className="bg-white" />
            </div>
          )}
          {product.imageUrls?.[0] ? (
            <div
              className="relative w-full h-full cursor-pointer group/image"
            >
              <Link href={getProductUrl(product)} className="absolute inset-0 z-0" title={product.title}>
                <SmartImage
                  product={product}
                  imageIndex={0}
                  sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, (max-width: 1279px) 25vw, (max-width: 1535px) 20vw, 17vw"
                  priority={priority}
                  quality={50}
                />
              </Link>
              <Button
                variant="ghost"
                className="absolute top-2 left-2 z-20 text-white bg-black/40 hover:bg-black/60 hidden group-hover/image:flex h-6 w-6 p-0 items-center justify-center rounded-md"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsLightboxOpen(true); }}
              >
                <Maximize2 className="h-[11px] w-[11px]" />
              </Button>
            </div>
          ) : null}

          {ownerActions.show && (
            <div className="absolute top-2 left-2 z-30" onClick={(e) => e.stopPropagation()}>
              <ListingOwnerEditButton href={ownerActions.editHref} />
            </div>
          )}
          <div className={cn("absolute top-2 z-10 flex flex-col gap-1 pointer-events-none", ownerActions.show ? "left-12" : "left-2")}>
            {mounted && hasViewed && (
              <Badge variant="secondary" className="inline-flex items-center justify-center h-6 w-6 bg-black/50 text-white rounded-full backdrop-blur-sm p-0">
                <Eye className="h-3 w-3" />
              </Badge>
            )}
            {product.status === 'sold' && (
              <Badge variant="destructive">
                Sold
              </Badge>
            )}
            {onCheckoutHold && (
              <Badge className="bg-amber-500 text-white" data-testid="card-on-hold">
                {holdLabel}
              </Badge>
            )}
          </div>
          {(shoeSizeBadge || bundleTierBadge) && (
            <div className="absolute bottom-2 right-2 z-20 pointer-events-none flex flex-col items-end gap-1">
              {shoeSizeBadge && <PhotoCornerBadge text={shoeSizeBadge} />}
              {bundleTierBadge && <PhotoCornerBadge text={bundleTierBadge} />}
            </div>
          )}
          {showViewsPill && (
            <span
              className="absolute top-2 left-1/2 -translate-x-1/2 z-20 pointer-events-none inline-flex items-center gap-1 rounded-full bg-black/70 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:text-xs font-bold text-white shadow-md"
              title={`${viewCount.toLocaleString()} views`}
              data-testid="listing-views-pill"
            >
              <Eye className="h-3 w-3" />
              {viewCount.toLocaleString()}
            </span>
          )}
          <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5">
            {ownerActions.show && (
              <ListingOwnerDeleteButton
                onClick={() => ownerActions.setConfirmOpen(true)}
                isDeleting={ownerActions.isDeleting}
              />
            )}
            <Button
              variant="secondary"
              size="icon"
              className={cn(
                "h-8 w-8 rounded-full bg-black/50 backdrop-blur-sm border-none transition-all duration-300",
                isFavorited ? "text-red-500 bg-red-50" : "text-white hover:bg-black/70"
              )}
              onClick={handleFavoriteToggle}
              title={isFavorited ? "Remove from Favorites" : "Add to Favorites"}
            >
              <Heart className={cn("h-4 w-4", isFavorited && "fill-current")} />
            </Button>
            <QuickView
              product={product}
              trigger={
                <Button
                  variant="secondary"
                  size="icon"
                  className="h-8 w-8 rounded-full bg-black/50 backdrop-blur-sm border-none text-white hover:bg-black/70 transition-all duration-300"
                  title="Quick View"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              }
            />
            {mounted && (isSuperAdmin || isAdmin) && (
              <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1">
                {isSuperAdmin && (
                  <EbaySearchModal
                    defaultQuery={getEbayQuery()}
                    trigger={
                      <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 border-none" title="Check eBay Prices">
                        <Search className="h-4 w-4" />
                      </Button>
                    }
                  />
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 border-none" aria-label="More actions">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link href={`/sell/create?edit=${product.id}`}>
                        <Edit className="mr-2 h-4 w-4" /> Edit Listing
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a
                        href={`https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(getEbayQuery())}&LH_Sold=1&LH_Complete=1`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Search className="mr-2 h-4 w-4" /> eBay Sold Items
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsDeleting(true); }} className="text-red-600">
                      <Trash2 className="mr-2 h-4 w-4" /> Delete Listing
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <AlertDialog open={isDeleting} onOpenChange={setIsDeleting}>
                  <AlertDialogContent onClick={(e) => e.stopPropagation()}>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this listing?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Are you sure you want to delete "{product.title}"? This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel onClick={(e) => { e.stopPropagation(); setIsDeleting(false); }}>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={handleDelete} className="bg-red-600">Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </div>
        </div>
        {!selectable && (
          <Link
            href={getProductUrl(product)}
            className="absolute inset-0 z-0"
            title={product.title}
          >
            <span className="sr-only">View {product.title}</span>
          </Link>
        )}
        <div className="p-4 flex flex-col justify-between flex-grow relative z-10 pointer-events-none">
          <div>
            <div className="flex items-center justify-between mb-1">
              <Badge variant="outline" className="text-xs pointer-events-auto">{product.category}</Badge>
              <div className="font-bold text-lg pointer-events-auto flex items-center gap-2">
                <DealIndicator />
                <PriceDisplay />
              </div>
            </div>
            <h3 className="text-lg font-semibold text-foreground group-hover:text-primary leading-tight">
              {product.title}
            </h3>
            <p className="text-sm text-muted-foreground mt-2 line-clamp-2">
              {product.description}
            </p>
          </div>
          {(isAdmin || isSuperAdmin) && (
            <div className="flex items-center gap-2 mt-4 pt-4 border-t pointer-events-auto" onClick={(e) => e.stopPropagation()}>
              <Button variant="outline" size="sm" asChild className="h-8 w-8 p-0" title="Edit">
                <Link href={`/sell/create?edit=${product.id}`}>
                  <Edit className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-8 p-0 text-orange-700 border-orange-100 hover:bg-orange-50"
                onClick={handleRenew}
                disabled={isRenewing}
                title="Renew Listing"
              >
                {isRenewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-8 p-0 text-red-600 border-red-100 hover:bg-red-50"
                onClick={() => setIsDeleting(true)}
                title="Delete"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>
      <ListingOwnerDeleteDialog
        title={product.title}
        open={ownerActions.confirmOpen}
        onOpenChange={ownerActions.setConfirmOpen}
        onConfirm={ownerActions.handleConfirmDelete}
      />
    </>
    );
  }

  // Mobile-only minimal tile: uniform 3:4 image with title overlay, whole tile links to listing
  const mobileTile = !selectable ? (
    <div
      className="md:hidden relative block w-full aspect-[3/4] overflow-hidden rounded-lg bg-white dark:bg-neutral-900"
      data-testid={`product-card-${product.id}`}
    >
      <Link
        href={getProductUrl(product)}
        title={product.title}
        className="absolute inset-0"
        data-testid="mobile-product-tile"
      >
        {activeImageUrl && (
          <Image
            src={activeImageUrl}
            alt={product.title}
            fill
            // Same sizes/quality as the desktop SmartImage below, so both variants resolve to one
            // image URL: the browser downloads (and preloads) it once instead of twice.
            sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, (max-width: 1279px) 25vw, (max-width: 1535px) 20vw, 17vw"
            quality={50}
            priority={priority}
            fetchPriority={priority ? 'high' : undefined}
            className="object-cover"
            style={productCoverStyle(product, safeImageIndex)}
          />
        )}
        <div className={cn("absolute right-1.5 z-10 flex flex-col items-end gap-1", ownerActions.show ? "top-12" : "top-1.5")}>
          {shoeSizeBadge && (
            <span className="bg-black/70 text-white text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-tight">
              {shoeSizeBadge}
            </span>
          )}
          {shoeConditionBadge && (
            <span className="bg-emerald-700/85 text-white text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-tight">
              {shoeConditionBadge}
            </span>
          )}
          {bundleTierBadge && (
            <span className="bg-black/70 text-white text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-tight">
              {bundleTierBadge}
            </span>
          )}
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-2 pb-2 pt-8">
          <p className={cn("truncate text-xs font-semibold leading-tight text-white", hasMultiplePhotos && "pr-12")} aria-hidden="true" title={product.title}>{tileTitle}</p>
        </div>
      </Link>
      {hasMultiplePhotos && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setActiveImageIndex(nextImageIndex);
          }}
          onTouchStart={preloadNextImage}
          title={isCardItem ? (isFlippedToBack ? 'Show front of card' : 'Flip to back of card') : `Next photo (${nextImageIndex + 1}/${photoCount})`}
          aria-label={isCardItem ? (isFlippedToBack ? 'Show front' : 'Show back') : `Show photo ${nextImageIndex + 1} of ${photoCount}`}
          className="absolute bottom-1.5 right-1.5 z-20 inline-flex items-center gap-1 rounded-full bg-black/75 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white backdrop-blur-sm active:scale-95 transition shadow"
        >
          <RotateCw className={cn('h-2.5 w-2.5 transition-transform duration-300', isFlippedToBack && 'rotate-180')} />
          <span>{isCardItem ? (isFlippedToBack ? 'Front' : 'Back') : `${safeImageIndex + 1}/${photoCount}`}</span>
        </button>
      )}
      {ownerActions.show && (
        <>
          <div className="absolute top-1.5 left-1.5 z-20" onClick={(e) => e.stopPropagation()}>
            <ListingOwnerEditButton href={ownerActions.editHref} />
          </div>
          <div className="absolute top-1.5 right-1.5 z-20" onClick={(e) => e.stopPropagation()}>
            <ListingOwnerDeleteButton
              onClick={() => ownerActions.setConfirmOpen(true)}
              isDeleting={ownerActions.isDeleting}
            />
          </div>
        </>
      )}
    </div>
  ) : null;

  // Grid View (default) - new style
  return (
    <>
    {mounted && hoverCursorPos && !hoverImgLoaded && createPortal(
      <div
        style={{ left: hoverCursorPos.x + 14, top: hoverCursorPos.y + 14 }}
        className="fixed z-50 pointer-events-none"
      >
        <Loader2 className="h-5 w-5 animate-spin text-primary drop-shadow-md" />
      </div>,
      document.body
    )}
    {mounted && hoverPreviewPos && hoverImgLoaded && activeImageUrl && createPortal(
      <Link
        href={getProductUrl(product)}
        onClick={() => setHoverPreviewPos(null)}
        onMouseEnter={handlePreviewBoxEnter}
        onMouseLeave={handlePreviewBoxLeave}
        style={{ left: hoverPreviewPos.left, top: hoverPreviewPos.top, width: hoverPreviewPos.width }}
        className="fixed z-50 block rounded-2xl border border-border bg-background/98 backdrop-blur-md shadow-2xl p-2 animate-in fade-in zoom-in-95 duration-150 cursor-pointer hover:border-primary/50"
      >
        <div className="relative w-full aspect-[5/7] rounded-xl bg-white dark:bg-neutral-900 overflow-hidden">
          <img
            src={activeImageUrl}
            alt={product.title}
            className="w-full h-full object-contain"
          />
        </div>
        <div className="pt-2 px-1 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-foreground line-clamp-1">{product.title}</span>
          <span className="font-black text-primary shrink-0">${Number(product.price || 0).toFixed(2)}</span>
        </div>
      </Link>,
      document.body
    )}
    {mobileTile}
    <div
      data-testid={`product-card-${product.id}`}
      className={cn(
      "group relative flex flex-col dark:bg-card rounded-2xl overflow-hidden border border-border/50 transition-all duration-500 h-full hover-lift max-w-full w-full",
      !selectable && "hidden md:flex",
      selectable && selected ? "border-primary ring-2 ring-primary ring-offset-2" : "hover:border-primary/30"
    )} onClick={() => selectable && onToggleSelect?.()}>
      <div
        className={cn("bg-white dark:bg-neutral-900 relative overflow-hidden shrink-0 w-full aspect-[5/7]")}
        onMouseEnter={handleImageMouseEnter}
        onMouseMove={handleImageMouseMove}
        onMouseLeave={handleImageMouseLeave}
        onPointerDown={handleImagePointerDown}
      >

        {selectable && (
          <div className="absolute top-3 left-3 z-20 pointer-events-auto" onClick={(e) => e.stopPropagation()}>
            <Checkbox checked={selected} onCheckedChange={() => onToggleSelect?.()} className="bg-white border-2 border-primary" />
          </div>
        )}

        {/* Top-Left Overlay: Title (Line 1) + Year & Tier underneath (Line 2) with subtle dark ghosting */}
        {(() => {
          const yearMatch = tileTitle.match(/^((?:19|20)\d{2}(?:-\d{2,4})?)\s+(.+)$/);
          const yearLine = yearMatch ? yearMatch[1] : (product.year ? String(product.year) : null);
          const nameLine = yearMatch ? yearMatch[2] : tileTitle;
          const rawTier = typeof product.multiCardTier === 'string' ? product.multiCardTier.toLowerCase() : '';
          const tierLabel =
            rawTier === 'gold' ? 'Gold' : rawTier === 'silver' ? 'Silver' : rawTier === 'bronze' ? 'Bronze' : null;
          const tierColor =
            rawTier === 'gold'
              ? 'text-yellow-300'
              : rawTier === 'silver'
                ? 'text-slate-200'
                : rawTier === 'bronze'
                  ? 'text-orange-300'
                  : '';
          const tierKey = isBundleTier(rawTier) ? rawTier : null;
          return (
            <div className="absolute top-2 left-2 right-16 z-20 pointer-events-none">
              <div className="inline-block max-w-full rounded-lg bg-black/55 backdrop-blur-sm px-2 py-1 text-white shadow-sm">
                <h3 className="text-[11px] sm:text-xs font-bold leading-tight truncate" title={product.title}>
                  {nameLine}
                </h3>
                {(yearLine || tierLabel) && (
                  <div className="text-[9px] sm:text-[10px] font-medium text-white/80 leading-tight truncate flex items-center gap-1">
                    {yearLine && <span>{yearLine}</span>}
                    {yearLine && tierLabel && <span className="opacity-60">-</span>}
                    {tierLabel && tierKey ? (
                      <Link
                        href={`/cards?tier=${tierKey}&group=cards`}
                        onClick={(e) => e.stopPropagation()}
                        title={TIER_TOOLTIP[tierKey]}
                        aria-label={`View ${tierLabel} listings`}
                        className={cn(
                          "font-bold pointer-events-auto hover:underline underline-offset-2",
                          tierColor
                        )}
                      >
                        {tierLabel}
                      </Link>
                    ) : tierLabel ? (
                      <span className={cn("font-bold", tierColor)}>{tierLabel}</span>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Top-Right Overlay: Price + compact Front/Back (cards) or Photo Cycle (shoes) pill */}
        <div className="absolute top-2 right-2 z-20 flex flex-col items-end gap-1 pointer-events-auto" onClick={(e) => e.stopPropagation()}>
          <div className="rounded-lg bg-black/55 backdrop-blur-sm px-2 py-1 text-white text-[11px] sm:text-xs font-black tracking-tight shadow-sm">
            ${Number(product.price || 0).toFixed(2)}
          </div>
          {hasMultiplePhotos && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                clearHoverTimers();
                setHoverCursorPos(null);
                setHoverPreviewPos(null);
                setActiveImageIndex(nextImageIndex);
              }}
              onMouseEnter={preloadNextImage}
              title={isCardItem ? (isFlippedToBack ? 'Show front of card' : 'Flip to back of card') : `Next photo (${nextImageIndex + 1}/${photoCount})`}
              aria-label={isCardItem ? (isFlippedToBack ? 'Show front' : 'Show back') : `Show photo ${nextImageIndex + 1} of ${photoCount}`}
              className="inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm hover:bg-black/90 transition shadow-sm"
            >
              <RotateCw className={cn('h-2.5 w-2.5 transition-transform duration-300', isFlippedToBack && 'rotate-180')} />
              <span>{isCardItem ? (isFlippedToBack ? 'Front' : 'Back') : `${safeImageIndex + 1}/${photoCount}`}</span>
            </button>
          )}
        </div>

        {/* Bottom-Left Overlay: Shoe Condition/Box Pill + Status Badges */}
        {(shoeConditionBadge || product.status === 'pending_approval' || product.status === 'sold') && (
          <div className="absolute bottom-2 left-2 z-20 flex items-center gap-1.5 pointer-events-none">
            {shoeConditionBadge && product.status !== 'sold' && (
              <span className="inline-flex items-center rounded-md bg-black/70 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-black uppercase tracking-tight text-emerald-300 shadow-md">
                {shoeConditionBadge}
              </span>
            )}
            {product.status === 'pending_approval' && (
              <Badge variant="outline" className="inline-flex items-center gap-1 bg-amber-700 text-white border-none font-bold px-1.5 py-0.5 rounded-md shadow-md pointer-events-auto text-[9px]">
                <Clock className="h-2.5 w-2.5" />
                PENDING
              </Badge>
            )}
            {product.status === 'sold' && (
              <Badge variant="destructive" className="inline-flex items-center gap-1 bg-primary text-primary-foreground font-black px-1.5 py-0.5 rounded-md shadow-md pointer-events-auto uppercase text-[9px]">
                SOLD
              </Badge>
            )}
          </div>
        )}

        {/* Bottom-Center Overlay: Rubbish Bin (left) · Views (middle) · Edit (right) */}
        {(showViewsPill || ownerActions.show) && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 pointer-events-none">
            {ownerActions.show && (
              <div className="pointer-events-auto" onClick={(e) => e.stopPropagation()}>
                <ListingOwnerDeleteButton
                  onClick={() => ownerActions.setConfirmOpen(true)}
                  isDeleting={ownerActions.isDeleting}
                />
              </div>
            )}
            {showViewsPill && (
              <span
                className="pointer-events-none inline-flex items-center gap-1 rounded-full bg-black/70 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:text-xs font-bold text-white shadow-md"
                title={`${viewCount.toLocaleString()} views`}
                data-testid="listing-views-pill"
              >
                <Eye className="h-3 w-3" />
                {viewCount.toLocaleString()}
              </span>
            )}
            {ownerActions.show && (
              <div className="pointer-events-auto" onClick={(e) => e.stopPropagation()}>
                <ListingOwnerEditButton href={ownerActions.editHref} />
              </div>
            )}
          </div>
        )}

        {/* Bottom-Right Overlay: Like (Heart) Button */}
        <div className="absolute bottom-2 right-2 z-20 flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="icon"
            className={cn(
              "h-8 w-8 rounded-full backdrop-blur-md border-none transition-all duration-300 pointer-events-auto shadow-md",
              isFavorited ? "text-red-500 bg-red-50/90" : "bg-black/50 text-white hover:bg-black/70"
            )}
            onClick={handleFavoriteToggle}
            title={isFavorited ? "Remove from Favorites" : "Add to Favorites"}
            aria-label={isFavorited ? "Remove from Favorites" : "Add to Favorites"}
          >
            <Heart className={cn("h-4 w-4", isFavorited && "fill-current")} />
          </Button>
          <div className="hidden">
            <QuickView
              product={product}
              trigger={
                <Button
                  variant="secondary"
                  size="icon"
                  className="h-8 w-8 rounded-full bg-black/40 backdrop-blur-md border-none text-white"
                  title="Quick View"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              }
            />
          </div>

          {mounted && (isSuperAdmin || isAdmin) && (
            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <div className="flex gap-1 group-hover:opacity-100 opacity-0 transition-opacity">
                {isSuperAdmin && (
                  <>
                    <Button
                      variant="secondary"
                      size="icon"
                      className="h-8 w-8 rounded-full bg-white/90 text-orange-700 hover:bg-white shadow-sm border border-slate-200"
                      asChild
                      title="eBay Sold Items"
                    >
                      <a
                        href={`https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(getEbayQuery())}&LH_Sold=1&LH_Complete=1`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                    <EbaySearchModal
                      defaultQuery={getEbayQuery()}
                      trigger={
                        <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-white/90 text-orange-700 hover:bg-white shadow-sm border border-slate-200" title="Check eBay Prices (In-App)">
                          <Search className="h-4 w-4" />
                        </Button>
                      }
                    />
                  </>
                )}
                <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-white/90 text-slate-700 hover:bg-white shadow-sm border border-slate-200" asChild title="Edit">
                  <Link href={`/sell/create?edit=${product.id}`}>
                    <Edit className="h-4 w-4" />
                  </Link>
                </Button>
                <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-white/90 text-red-600 hover:bg-white shadow-sm border border-slate-200" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsDeleting(true); }} title="Delete">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 border-none" aria-label="More options">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link href={`/sell/create?edit=${product.id}`}>
                      <Edit className="mr-2 h-4 w-4" /> Edit Listing
                    </Link>
                  </DropdownMenuItem>
                  {isSuperAdmin && (
                    <>
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setIsGradeModalOpen(true);
                        }}
                      >
                        <Sparkles className="mr-2 h-4 w-4 text-primary" /> {/shoe|sneaker|footwear|kick/i.test(`${product.category || ''} ${product.subCategory || ''}`) ? 'Shoe Check (0–10)' : 'Grade Check (0–10)'}
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <a
                          href={`https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(getEbayQuery())}&LH_Sold=1&LH_Complete=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Search className="mr-2 h-4 w-4" /> eBay Sold Items
                        </a>
                      </DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuItem onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleToggleHold(); }}>
                    <Shield className="mr-2 h-4 w-4" />
                    {product.status === 'on_hold' ? "Release Hold" : "Place on Hold"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsDeleting(true); }} className="text-red-600">
                    <Trash2 className="mr-2 h-4 w-4" /> Delete Listing
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <AlertDialog open={isDeleting} onOpenChange={setIsDeleting}>
                <AlertDialogContent onClick={(e) => e.stopPropagation()}>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this listing?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Are you sure you want to delete "{product.title}"? This action cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel onClick={(e) => { e.stopPropagation(); setIsDeleting(false); }}>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} className="bg-red-600">Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
        {product.imageUrls?.[0] && (
          <Link
            href={getProductUrl(product)}
            className="relative w-full h-full cursor-pointer overflow-hidden block"
            title={product.title}
          >
            <SmartImage
              product={product}
              imageIndex={safeImageIndex}
              sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, (max-width: 1279px) 25vw, (max-width: 1535px) 20vw, 17vw"
              priority={priority}
              quality={50}
            />
          </Link>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
      </div>

      {!selectable && (
        <Link
          href={getProductUrl(product)}
          className="absolute inset-0 z-0"
          title={product.title}
          aria-label={product.title}
        >
          <span className="sr-only">View {product.title}</span>
        </Link>
      )}

      {isAdmin && (
        <div className="p-2 border-t flex items-center gap-2 pointer-events-auto relative z-10" onClick={(e) => e.stopPropagation()}>
          <Button variant="secondary" size="sm" asChild className="h-8 flex-1 gap-1.5" title="Edit">
            <Link href={`/sell/create?edit=${product.id}`}>
              <Edit className="h-3.5 w-3.5" />
              Edit
            </Link>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="h-8 w-8 p-0 text-orange-700"
            onClick={handleRenew}
            disabled={isRenewing}
            title="Renew Listing"
          >
            {isRenewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="h-8 w-8 p-0 text-red-600"
            onClick={() => setIsDeleting(true)}
            title="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
      <ProductImageLightbox
        images={product.imageUrls}
        isOpen={isLightboxOpen}
        onOpenChange={setIsLightboxOpen}
        title={product.title}
      />
      {isSuperAdmin && product.imageUrls?.[0] && (
        /shoe|sneaker|footwear|kick/i.test(`${product.category || ''} ${product.subCategory || ''}`) ? (
          <AdminShoeCheckModal
            open={isGradeModalOpen}
            onClose={() => setIsGradeModalOpen(false)}
            productId={product.id}
            title={product.title}
            brand={product.brand}
            imageUrls={product.imageUrls}
            initialResult={(product as any).adminShoeCheck ?? null}
          />
        ) : (
          <AdminCardGradeModal
            open={isGradeModalOpen}
            onClose={() => setIsGradeModalOpen(false)}
            productId={product.id}
            title={product.title}
            frontImageUrl={product.imageUrls[0]}
            backImageUrl={product.imageUrls[1] ?? null}
            initialResult={(product as any).adminGradeCheck ?? null}
          />
        )
      )}
      {/* Mounted on first open only: the modal reads the cart, and every card subscribing to
          the cart re-rendered the homepage rails mid-hydration when a saved cart was restored. */}
      {(isMultiDealModalOpen || multiDealModalMounted) && (
        <MultiDealSelectionModal
          open={isMultiDealModalOpen}
          onOpenChange={setIsMultiDealModalOpen}
          product={product}
          eligibleProducts={multiDealCandidates}
          loading={loadingMultiDealCandidates}
        />
      )}
    </div>
    <ListingOwnerDeleteDialog
      title={product.title}
      open={ownerActions.confirmOpen}
      onOpenChange={ownerActions.setConfirmOpen}
      onConfirm={ownerActions.handleConfirmDelete}
    />
    </>
  );
}
