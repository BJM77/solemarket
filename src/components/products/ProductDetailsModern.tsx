'use client';
import WatchPriceButton from '@/components/wants/WatchPriceButton';
import { AdminCardGradeModal } from '@/components/admin/AdminCardGradeModal';
import { AdminShoeCheckModal } from '@/components/admin/AdminShoeCheckModal';
import { TransferListingsModal } from '@/components/admin/TransferListingsModal';
import { ListingSequenceNav } from './ListingSequenceNav';
import { usePublicSeller } from '@/hooks/use-public-seller';
import { isPokemonListing } from '@/lib/pokemon-listings';
import { isCoinListing } from '@/lib/coin-listings';
import { coinSpecRows } from '@/lib/coins/display';
import { tcgSpecRows } from '@/lib/pokemon/display';

import { getProductUrl } from '@/lib/utils/url';
import { facetCategory } from '@/lib/filters/params';
import { resolveSellerName } from '@/lib/utils/seller-name';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useMobileNav } from '@/context/MobileNavContext';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Pencil, Facebook, Sparkles, ArrowRightLeft, Lock } from 'lucide-react';
import { deleteListing } from '@/app/actions/seller/seller-actions';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import Image from 'next/image';
import { productCoverStyle } from '@/lib/images/focal-point';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Share2,
    Heart,
    Store,
    ShieldCheck,
    CheckCircle,
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    MessageSquare,
    Phone,
    ShoppingCart,
    Loader2,
    Search,
    Trash2,
    MapPin,
    Clock,
    Gavel,
    ExternalLink,
    Mail,
    DollarSign,
    Tag
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from "@/lib/utils/ui";
import { formatPrice } from "@/lib/utils/format";
import { safeDate } from "@/lib/utils/serialization";
import { contactHoldEndsAt, isContactHeldByOther } from "@/lib/listings/contact-hold";
import { loadFirebase, getIdTokenLazy as getCurrentUserIdToken } from '@/lib/firebase/lazy';
import { useCart } from '@/context/CartContext';
import type { Product, UserProfile } from '@/lib/types';
import { useViewedProducts } from '@/context/ViewedProductsContext';
import { useUser, useFirebaseRef, useDoc } from '@/firebase';
import { deleteProductByAdmin, updateProductCategoryByAdmin } from '@/app/actions/admin/admin';
import { recordProductView } from '@/app/actions/marketplace/products';
import { trackEcommerceEvent } from '@/lib/analytics';
import { incrementProductContactCount, recordProductEnquiry, holdProductAction } from '@/app/actions/marketplace/product-updates';
import { sendActionVerificationEmail } from '@/app/actions/auth/email-verification';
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
import ProductGrid from '@/components/products/ProductGrid';
import ProductCard from '@/components/products/ProductCard';
import ProductGridSkeleton from '@/components/products/ProductGridSkeleton';
import ProductImageGallery from '@/components/products/ProductImageGallery';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EbaySearchModal } from '@/components/admin/EbaySearchModal';
import { acceptBidAction } from '@/app/actions/marketplace/bidding';
import { getRecentViewCount } from '@/app/actions/marketplace/products';
import { useRecordRecentView } from '@/lib/use-record-recent-view';
import { TrendingUp } from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { ProductHeaderInfo } from './ProductHeaderInfo';
import { PsaCertBadge } from './PsaCertBadge';
import { StickyProductFooter } from '@/components/products/StickyProductFooter';
import { GuestCheckoutDialog } from '@/components/checkout/GuestCheckoutDialog';
import { HoldCountdown } from '@/components/checkout/HoldCountdown';
import { cartHoldId, holdEndsAt, isOnCheckoutHold, isReservedForBuyer } from '@/lib/checkout/holds';
import { getListingRequestCountAction } from '@/app/actions/marketplace/requests';
import { useProvenanceData } from '@/hooks/use-provenance-data';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MultiDealSelectionModal } from '@/components/products/MultiDealSelectionModal';
import { getSellerMultibuyEligibleItems } from '@/app/actions/marketplace/multibuy-items';
import { isBundleTier } from '@/lib/tier-bundles';

// Below-the-fold / on-demand UI: split into separate chunks to cut product-page JS.
const FacebookExportDialog = dynamic(() => import('@/components/products/FacebookExportDialog').then((m) => m.FacebookExportDialog), { ssr: false });
const ConditionGuide = dynamic(() => import('./ConditionGuide').then((m) => m.ConditionGuide));
const OfferModal = dynamic(() => import('@/components/products/OfferModal').then((m) => m.OfferModal));
const InlineListingEditor = dynamic(() => import('@/components/products/InlineListingEditor').then((m) => m.InlineListingEditor), { ssr: false });
const GuestMessageDialog = dynamic(() => import('@/components/product/GuestMessageDialog').then((m) => m.GuestMessageDialog));
const BiddingInterface = dynamic(() => import('@/components/products/BiddingInterface').then((m) => m.BiddingInterface));
const ProductBundleOffers = dynamic(() => import('@/components/bundles/ProductBundleOffers').then((m) => m.ProductBundleOffers));
const SizeChart = dynamic(() => import('@/components/sneakers/SizeChart').then((m) => m.SizeChart));
const RelatedProductsCarousel = dynamic(() => import('@/components/product/RelatedProductsCarousel').then((m) => m.RelatedProductsCarousel));
const MarketIndexWidget = dynamic(() => import('@/components/products/MarketIndexWidget').then((m) => m.MarketIndexWidget));
const ProvenanceLedger = dynamic(() => import('@/components/trust/ProvenanceLedger').then((m) => m.ProvenanceLedger));
const QRCodeCanvas = dynamic(() => import('qrcode.react').then((m) => m.QRCodeCanvas), { ssr: false });

const ADMIN_CATEGORIES = {
    'Sneakers': ['Basketball', 'Lifestyle', 'Running', 'Other'],
    'Collector Cards': ['Basketball Cards', 'Rookies', 'Jordan', 'Kobe', 'Curry', 'Wembanyama', 'Signed', 'Flag', 'Top 100', 'Sports Cards', 'Trading Cards', 'Other'],
    'Coins': ['Australian Coins', 'World Coins', 'Gold', 'Silver', 'Proof Sets', 'Banknotes', 'Error Coins', 'Other'],
    'Streetwear': ['T-Shirts', 'Hoodies', 'Pants', 'Jackets', 'Caps', 'Other'],
    'Accessories': ['Bags', 'Socks', 'Shoe Care', 'Other']
};

export default function ProductDetailsModern({
    productId,
    initialProduct,
    initialSeller,
    adjacentProducts = { prevId: null, nextId: null },
    initialRelatedProducts
}: {
    productId: string;
    initialProduct: Product;
    initialSeller: UserProfile | null;
    adjacentProducts?: { prevId: string | null; nextId: string | null };
    initialRelatedProducts?: Product[];
}) {
    const router = useRouter();
    const { toast } = useToast();
    const { user, isUserLoading } = useUser();
    const { addItem } = useCart();
    const { markAsViewed } = useViewedProducts();

    const [isDeleting, setIsDeleting] = useState(false);
    const [isInlineEditing, setIsInlineEditing] = useState(false);
    const [isPhoneRevealed, setIsPhoneRevealed] = useState(false);
    // Released by the server only after a successful enquiry/hold (never on the public doc).
    const [heldContact, setHeldContact] = useState<{ phone: string; proofOfSaleUrl: string } | null>(null);
    const [isSafetyModalOpen, setIsSafetyModalOpen] = useState(false);
    const [isGuestMessageOpen, setIsGuestMessageOpen] = useState(false);
    const [isGuestVerificationOpen, setIsGuestVerificationOpen] = useState(false);
    const [isGuestCheckoutOpen, setIsGuestCheckoutOpen] = useState(false);
    // Re-render when a checkout hold runs out so the listing becomes buyable again.
    const [, setHoldTick] = useState(0);
    // Public "X requests" note (a count only; never other buyers' details).
    const [requestCount, setRequestCount] = useState(0);
    const requestCountId = productId;
    useEffect(() => {
        if (!requestCountId) return;
        let cancelled = false;
        getListingRequestCountAction(String(requestCountId)).then((n) => { if (!cancelled) setRequestCount(Number(n) || 0); }).catch(() => {});
        return () => { cancelled = true; };
    }, [requestCountId]);
    const [guestEmail, setGuestEmail] = useState('');
    const [guestCode, setGuestCode] = useState('');
    const [verifyingGuest, setVerifyingGuest] = useState(false);
    const [recentViews, setRecentViews] = useState<number>(0);
    const [sellerMultibuyProducts, setSellerMultibuyProducts] = useState<Product[]>([]);
    const [loadingSellerMultibuy, setLoadingSellerMultibuy] = useState(false);
    const [moreFromSeller, setMoreFromSeller] = useState<Product[]>([]);
    const [isMultiDealModalOpen, setIsMultiDealModalOpen] = useState(false);
    const [multiDealCandidates, setMultiDealCandidates] = useState<Product[]>([]);
    const [loadingMultiDealCandidates, setLoadingMultiDealCandidates] = useState(false);

    // Initial load of guest data
    useEffect(() => {
        const savedEmail = localStorage.getItem('guest_email');
        const savedCode = localStorage.getItem('guest_code');
        if (savedEmail) setGuestEmail(savedEmail);
        if (savedCode) setGuestCode(savedCode);
    }, []);
    const viewRecordedRef = useRef<string | null>(null);

    // Super admin check
    const { isAdmin: hasAdminRole } = useUserPermissions();
    const isSuperAdmin = Boolean((user?.uid && SUPER_ADMIN_UIDS.includes(user.uid)) || (user?.email && SUPER_ADMIN_EMAILS.includes(user.email.toLowerCase())) || hasAdminRole);
    useEffect(() => {
        const fetchRecentViews = async () => {
            try {
                const count = await getRecentViewCount(productId, 24);
                setRecentViews(count);
            } catch (error) {
                console.error("Failed to fetch recent views:", error);
            }
        };
        fetchRecentViews();
    }, [productId]);

    const productRef = useFirebaseRef(({ db, fs: { doc } }) => doc(db, 'products', productId), [productId]);
    const { data: product, isLoading: isProductLoading, error: productError } = useDoc<Product>(productRef, {
        initialData: initialProduct,
    });
    // Header "recently viewed" strip (desktop).
    useRecordRecentView(product ? { ...product, id: product.id || String(productId) } : null);

    const provenanceData = useProvenanceData(product || initialProduct);

    useEffect(() => {
        if (!product?.sellerId || !product?.multibuyEnabled) {
            setSellerMultibuyProducts([]);
            return;
        }

        const fetchSellerMultibuy = async () => {
            setLoadingSellerMultibuy(true);
            try {
                const { db, fs: { doc, collection, query, where, getDocs, limit, addDoc, serverTimestamp, deleteDoc, setDoc } } = await loadFirebase();
                const q = query(
                    collection(db, 'products'),
                    where('sellerId', '==', product.sellerId),
                    where('category', '==', product.category),
                    where('multibuyEnabled', '==', true),
                    where('status', '==', 'available'),
                    limit(6)
                );
                const querySnapshot = await getDocs(q);
                const sameSection = (item: Product) =>
                    isPokemonListing(item) === isPokemonListing(product) && isCoinListing(item) === isCoinListing(product);
                const productsData = querySnapshot.docs
                    .filter(doc => doc.id !== productId)
                    .map(doc => ({ id: doc.id, ...doc.data() })) as Product[];
                setSellerMultibuyProducts(productsData.filter(sameSection));
            } catch (error) {
                console.error("Error fetching seller multibuy products:", error);
            } finally {
                setLoadingSellerMultibuy(false);
            }
        };

        fetchSellerMultibuy();
    }, [product, product?.sellerId, product?.category, productId, product?.multibuyEnabled]);

    useEffect(() => {
        if (!product?.sellerId) {
            setMoreFromSeller([]);
            return;
        }
        let cancelled = false;
        const fetchMoreFromSeller = async () => {
            try {
                const { db, fs: { collection, query, where, getDocs, limit } } = await loadFirebase();
                const q = query(
                    collection(db, 'products'),
                    where('sellerId', '==', product.sellerId),
                    where('status', '==', 'available'),
                    limit(8)
                );
                const snap = await getDocs(q);
                if (cancelled) return;
                const sameSection = (item: Product) =>
                    isPokemonListing(item) === isPokemonListing(product) && isCoinListing(item) === isCoinListing(product);
                const items = snap.docs
                    .filter(d => d.id !== productId)
                    .map(d => ({ id: d.id, ...d.data() })) as Product[];
                setMoreFromSeller(items.filter(sameSection).slice(0, 6));
            } catch (err) {
                console.error("Error fetching more from seller:", err);
            }
        };
        fetchMoreFromSeller();
        return () => { cancelled = true; };
    }, [product, product?.sellerId, productId]);

    // Shoe-size labels and the size guide only make sense for footwear.
    const isShoeListing = facetCategory(product?.category) === 'sneakers';
    const { data: seller, isLoading: isSellerLoading } = usePublicSeller(product?.sellerId, initialSeller ?? null);
    const sellerDisplayName = resolveSellerName(seller, product?.sellerName);

    const favoriteRef = useFirebaseRef(({ db, fs: { doc } }) =>
        user?.uid ? doc(db, `users/${user.uid}/favorites/${productId}`) : null
        , [user?.uid, productId]);
    const { data: favorite } = useDoc(favoriteRef);
    const isFavorited = favorite !== null;

    const toggleFavorite = useCallback(async () => {
        if (!user || !favoriteRef) {
            router.push(`/sign-in?redirect=${encodeURIComponent(product ? getProductUrl(product) : `/product/${productId}`)}`);
            return;
        }
        const { db, fs: { doc, collection, query, where, getDocs, limit, addDoc, serverTimestamp, deleteDoc, setDoc } } = await loadFirebase();
        if (isFavorited) {
            await deleteDoc(favoriteRef);
            toast({ title: "Removed from favorites." });
        } else {
            await setDoc(favoriteRef, {
                productId: productId,
                addedAt: serverTimestamp(),
            });
            toast({ title: "Added to favorites!" });
        }
    }, [user, favoriteRef, isFavorited, productId, product, router, toast]);

    const handleShare = useCallback((platform: 'fb' | 'ig') => {
        if (typeof window === 'undefined') return;
        const url = window.location.href;
        
        if (platform === 'fb') {
            const fbShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
            window.open(fbShareUrl, 'facebook-share-dialog', 'width=800,height=600');
        } else {
            // Instagram doesn't have a direct URL sharer, so we copy link
            navigator.clipboard.writeText(url);
            toast({ title: "Link Copied!", description: "Share this link on your Instagram stories or bio." });
        }
    }, [toast]);

    const handleMarketplaceShare = useCallback(async () => {
        if (!product || typeof window === 'undefined') return;
        
        // Formatted for quick pasting
        const marketplaceTitle = product.title;
        const marketplacePrice = product.price.toString();
        const marketplaceDescription = `💰 Price: $${product.price}\n✨ Condition: ${product.condition}\n\n✅ Buy securely with Buyer Protection here: ${window.location.href}\n\n${product.description || ''}`;
        
        // Copy a consolidated block as a backup
        const fullPayload = `${marketplaceTitle}\n\n${marketplaceDescription}`;
        navigator.clipboard.writeText(fullPayload);
        
        // Helper to trigger image download
        const triggerDownload = async (imageUrl: string) => {
            try {
                const response = await fetch(imageUrl);
                const blob = await response.blob();
                const blobUrl = window.URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = blobUrl;
                link.download = `benched-${product.title.toLowerCase().replace(/\s+/g, '-')}.jpg`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                window.URL.revokeObjectURL(blobUrl);
            } catch (err) {
                console.error("Image download failed:", err);
                window.open(imageUrl, '_blank');
            }
        };

        if (product.imageUrls && product.imageUrls.length > 0) {
            await triggerDownload(product.imageUrls[0]);
        }
        
        toast({ 
            title: "Quick Share Ready!", 
            description: "1. Photo downloaded. 2. Details copied to clipboard. 3. Just PASTE into the Facebook window!" 
        });
        
        // Open FB Marketplace
        // We remove the non-functional params to avoid Facebook security flags
        window.open('https://www.facebook.com/marketplace/create/item', '_blank');
    }, [product, toast]);

    const [isPostingFB, setIsPostingFB] = useState(false);
    const [isFbExportOpen, setIsFbExportOpen] = useState(false);

    const handleOfficialFBPost = async () => {
        if (!user || !product) return;
        
        // Changed to allow if user is superadmin OR if user is the seller
        if (!isSuperAdmin && user.uid !== product.sellerId) {
             toast({ title: "Unauthorized", description: "You must own this listing to post it to the main page.", variant: 'destructive' });
             return;
        }

        setIsPostingFB(true);
        try {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) throw new Error("Auth required");

            const response = await fetch('/api/admin/facebook/post', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({
                    productId: product.id,
                    title: product.title,
                    imageUrl: product.imageUrls[0],
                    link: `${window.location.origin}/product/${product.id}`
                })
            });

            const result = await response.json();
            if (result.success) {
                toast({ title: "Posted to Facebook!", description: result.message });
            } else {
                throw new Error(result.error);
            }
        } catch (error: any) {
            toast({ 
                variant: 'destructive', 
                title: "Posting Failed", 
                description: error.message 
            });
        } finally {
            setIsDeleting(false);
        }
    };

    const handleStartConversation = async () => {
        try {
            if (product?.externalUrl) {
                let url = product.externalUrl.trim();
                if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
                window.open(url, '_blank', 'noopener,noreferrer');
                return;
            }

            if (!user || !product) {
                if (!user && product) {
                    // Open guest message dialog instead of forcing sign-in
                    setIsGuestMessageOpen(true);
                }
                return;
            }

            if (user.uid === product.sellerId) {
                toast({ title: "You can't message yourself.", variant: 'destructive' });
                return;
            }

            const { db, fs: { doc, collection, query, where, getDocs, limit, addDoc, serverTimestamp, deleteDoc, setDoc } } = await loadFirebase();
            const conversationQuery = query(
                collection(db, 'conversations'),
                where('participantIds', 'array-contains', user.uid)
            );

            const querySnapshot = await getDocs(conversationQuery);
            let existingConversation: any = null;

            querySnapshot.forEach(doc => {
                const data = doc.data();
                if (data.participantIds.includes(product.sellerId) && data.productContext?.id === product.id) {
                    existingConversation = { id: doc.id, ...data };
                }
            });

            if (existingConversation) {
                router.push(`/messages/${existingConversation.id}`);
            } else {
                const newConversationRef = await addDoc(collection(db, 'conversations'), {
                    participantIds: [user.uid, product.sellerId],
                    participants: {
                        [user.uid]: {
                            displayName: user.displayName || 'Buyer',
                            photoURL: user.photoURL || '',
                        },
                        [product.sellerId]: {
                            displayName: sellerDisplayName,
                            photoURL: '',
                        }
                    },
                    lastMessage: {
                        text: 'Conversation started',
                        timestamp: serverTimestamp(),
                        senderId: 'system',
                    },
                    productContext: {
                        id: product.id,
                        title: product.title,
                        imageUrl: product.imageUrls?.[0] || '',
                    }
                });
                router.push(`/messages/${newConversationRef.id}`);
            }
        } catch (error: any) {
            console.error("Error starting conversation:", error);
            toast({ title: "Could not start conversation", description: error.message || "An unexpected error occurred", variant: "destructive" });
        }
    };

    const handleBuyNow = () => {
        if (!product) return;
        if (product.externalUrl) {
            let url = product.externalUrl.trim();
            if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
            window.open(url, '_blank', 'noopener,noreferrer');
            return;
        }
        if (isOnCheckoutHold(product as any, undefined, cartHoldId(user?.uid))) {
            toast(isReservedForBuyer(product as any, undefined, cartHoldId(user?.uid))
                ? { title: 'Reserved', description: 'The seller has reserved this for another buyer. It goes back on sale if they relist it.' }
                : { title: 'On hold', description: 'Another buyer is paying for this right now. Check back when the timer ends.' });
            return;
        }
        if (!user) {
            if (isUserLoading) return;
            // Guest request: no account needed. The seller accepts before anything is reserved.
            setIsGuestCheckoutOpen(true);
            return;
        }

        // Allow staff/admins AND established buyers/sellers to bypass
        const role = (user as any).role;
        const isExempt = ['admin', 'superadmin', 'buyer', 'seller'].includes(role);
        const emailVerified = (user as any).emailVerified;

        if (!isExempt && !emailVerified) {
            toast({
                title: "Email Verification Required",
                description: "Please verify your email address to buy items.",
                variant: "destructive"
            });
            router.push('/verify');
            return;
        }

        addItem(product, 1);

        // Check if item is part of a multi deal (multiCardTier or fixed bundle)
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
            title: "Added to Cart!",
            description: `${product.title} is now in your cart. Redirecting to checkout...`,
        });
        router.push('/checkout');
    };

    const handleAcceptBid = async (bidId: string) => {
        try {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) throw new Error("Authentication session expired.");

            const result = await acceptBidAction(product!.id, idToken, bidId);

            if (!result.success) {
                throw new Error(result.error);
            }
            toast({
                title: "Bid Accepted",
                description: "You have accepted the offer!",
            });
        } catch (err: any) {
            toast({
                variant: "destructive",
                title: "Error",
                description: err.message,
            });
        }
    };
    const [isEnquiring, setIsEnquiring] = useState(false);

    const handleRevealContact = async () => {
        setIsSafetyModalOpen(false); // Auto-close safety modal
        if (!user) {
            setIsGuestVerificationOpen(true);
            return;
        }

        setIsEnquiring(true);
        try {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) throw new Error("Authentication required");

            // --- AUTHENTICATED USERS: Record enquiry and apply hold ---
            const result = await recordProductEnquiry(productId, user.uid, undefined, undefined, idToken);
            
            if (result.success) {
                setHeldContact({ phone: (result as any).sellerPhone || '', proofOfSaleUrl: (result as any).proofOfSaleUrl || '' });
                setIsPhoneRevealed(true);
                trackEcommerceEvent.contactRevealed(product);
                toast({
                    title: "Hold Active (5 Mins)",
                    description: "You have a 5-minute window to contact the seller."
                });
            } else {
                throw new Error(result.error);
            }
        } catch (error: any) {
            toast({
                variant: 'destructive',
                title: "Enquiry Failed",
                description: error.message || "Failed to initiate enquiry."
            });
        } finally {
            setIsEnquiring(false);
        }
    };

    const handleGuestVerifyAndReveal = async () => {
        if (!guestEmail || !guestCode) {
            toast({ title: "Missing Information", description: "Please enter both email and verification code.", variant: "destructive" });
            return;
        }

        setVerifyingGuest(true);
        try {
            const result = await recordProductEnquiry(productId, undefined, guestEmail, guestCode);
            
            if (result.success) {
                // Persist successful guest verification
                localStorage.setItem('guest_email', guestEmail);
                localStorage.setItem('guest_code', guestCode);

                setHeldContact({ phone: (result as any).sellerPhone || '', proofOfSaleUrl: (result as any).proofOfSaleUrl || '' });
                setIsPhoneRevealed(true);
                setIsGuestVerificationOpen(false);
                
                // Track contact revealed for guest after verification
                trackEcommerceEvent.contactRevealed(product);

                toast({
                    title: "Hold Active (5 Mins)",
                    description: "You have a 5-minute window to contact the seller."
                });
            } else {
                toast({
                    variant: 'destructive',
                    title: "Verification Failed",
                    description: result.error
                });
            }
        } catch (e: any) {
            toast({ title: "Error", description: e.message, variant: "destructive" });
        } finally {
            setVerifyingGuest(false);
        }
    };

    const handleSendGuestCode = async () => {
        if (!guestEmail || !guestEmail.includes('@')) {
            toast({ title: "Invalid Email", description: "Please enter a valid email address.", variant: "destructive" });
            return;
        }
        setVerifyingGuest(true);
        try {
            const result = await sendActionVerificationEmail(guestEmail);
            if (result.success) {
                toast({ title: "Code Sent", description: "Check your email for the verification code." });
            } else {
                toast({ title: "Error", description: result.error, variant: "destructive" });
            }
        } catch (e: any) {
            toast({ title: "Error", description: e.message, variant: "destructive" });
        } finally {
            setVerifyingGuest(false);
        }
    };

    const [isAdminCategoryOpen, setIsAdminCategoryOpen] = useState(false);
    const [isGradeModalOpen, setIsGradeModalOpen] = useState(false);
    const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
    const [savedGradeCheck, setSavedGradeCheck] = useState<any>((product as any)?.adminGradeCheck ?? null);
    const [savedShoeCheck, setSavedShoeCheck] = useState<any>((product as any)?.adminShoeCheck ?? null);
    const [adminSelectedCategory, setAdminSelectedCategory] = useState(product?.category || initialProduct.category || 'Sneakers');
    const [adminSelectedSubCategory, setAdminSelectedSubCategory] = useState(product?.subCategory || initialProduct.subCategory || '');
    const [isSavingCategory, setIsSavingCategory] = useState(false);

    const handleUpdateCategory = async () => {
        setIsSavingCategory(true);
        try {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) throw new Error("Authentication session expired.");
            
            const result = await updateProductCategoryByAdmin(
                productId,
                adminSelectedCategory,
                adminSelectedSubCategory || undefined,
                idToken
            );
            
            if (result.success) {
                toast({ title: "Category Updated", description: result.message });
                setIsAdminCategoryOpen(false);
                router.refresh();
            } else {
                throw new Error(result.error);
            }
        } catch (error: any) {
            toast({
                variant: "destructive",
                title: "Failed to Update Category",
                description: error.message || "An unexpected error occurred."
            });
        } finally {
            setIsSavingCategory(false);
        }
    };

    const handleDelete = async (e: React.MouseEvent) => {
        e.preventDefault();
        const isListingOwner = Boolean(user?.uid && product?.sellerId === user.uid);
        if (!isSuperAdmin && !isListingOwner) return;
        setIsDeleting(true);
        try {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) throw new Error("Authentication session expired.");
            // Server re-checks: admin action requires admin, deleteListing requires owner/admin.
            const result: any = isSuperAdmin
                ? await deleteProductByAdmin(productId, idToken)
                : await deleteListing(idToken, productId);
            if (!result.success) throw new Error(result.error);
            toast({ title: "Product Deleted", description: result.message || "Listing removed." });
            if (isListingOwner) {
                router.push('/sell/dashboard');
            } else {
                router.push(isCoinListing(product) ? '/coins/browse' : '/browse');
            }
        } catch (error: any) {
            toast({ variant: "destructive", title: "Deletion Failed", description: error.message || "An error occurred." });
        } finally {
            setIsDeleting(false);
        }
    };

    useEffect(() => {
        if (!productId || !product || isUserLoading || viewRecordedRef.current === productId) return;
        // Skip automated crawlers / headless bots
        if (typeof navigator !== 'undefined' && (navigator.webdriver || /bot|crawl|spider|slurp|headless/i.test(navigator.userAgent || ''))) {
            viewRecordedRef.current = productId;
            return;
        }
        // Never count admin or seller self-views
        if (isSuperAdmin || hasAdminRole || (user?.uid && user.uid === product.sellerId)) {
            viewRecordedRef.current = productId;
            return;
        }

        // 30-minute per-browser-session cooldown so refreshes & Back/Forward don't inflate views
        const sessionKey = `benched_viewed_${productId}`;
        try {
            const lastViewed = Number(sessionStorage.getItem(sessionKey) || '0');
            if (lastViewed && Date.now() - lastViewed < 30 * 60 * 1000) {
                viewRecordedRef.current = productId;
                return;
            }
            sessionStorage.setItem(sessionKey, String(Date.now()));
        } catch {
            // sessionStorage unavailable; server-side cooldown still protects
        }

        viewRecordedRef.current = productId;

        let viewerId = user?.uid;
        if (!viewerId) {
            try {
                const stored = localStorage.getItem('benched_anon_vid');
                if (stored) {
                    viewerId = stored;
                } else {
                    const fresh = `anon_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
                    localStorage.setItem('benched_anon_vid', fresh);
                    viewerId = fresh;
                }
            } catch {
                // fallback to anonymous increment
            }
        }

        const recordView = async () => {
            try {
                await recordProductView(productId, viewerId);
                trackEcommerceEvent.viewItem(product);
            } catch (error) {
                console.error("Failed to record product view:", error);
            }
        };
        recordView();
    }, [productId, user?.uid, product, isUserLoading, isSuperAdmin, hasAdminRole]);

    useEffect(() => {
        if (product) {
            markAsViewed(productId);
        }
    }, [product, productId, markAsViewed]);

    const isLoading = isProductLoading || isSellerLoading;
    // Recreate only when the URL list actually changes (a views-count snapshot would otherwise remount the gallery).
    const galleryImageKey = (product || initialProduct)?.imageUrls?.join('\0') ?? '';
    const galleryImages = useMemo(
        () => (galleryImageKey ? galleryImageKey.split('\0') : []),
        [galleryImageKey],
    );


    // Mobile bottom nav: centre button is BUY for buyers, EDIT for the listing owner, SELL elsewhere.
    const { setBuyAction } = useMobileNav();
    const buyNowRef = useRef(handleBuyNow);
    buyNowRef.current = handleBuyNow;
    const navHeldByOther = isContactHeldByOther(product, user?.uid);
    const navIsOwner = !!user && user.uid === product?.sellerId;
    const navBuyable = !!product && !navIsOwner && !product.isReverseBidding && !product.isUntimed;
    const navBuyDisabled = !product || (product.quantity || 0) <= 0 || (!!product.status && product.status !== 'available') || navHeldByOther || isOnCheckoutHold(product as any, undefined, cartHoldId(user?.uid));

    // Buy Now from a listing card while signed out lands here with ?buy=1: open guest checkout.
    useEffect(() => {
        if (typeof window === 'undefined' || isUserLoading || user || !product) return;
        const params = new URLSearchParams(window.location.search);
        if (params.get('buy') !== '1') return;
        params.delete('buy');
        const qs = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
        if (!isOnCheckoutHold(product as any) && product.status === 'available') setIsGuestCheckoutOpen(true);
    }, [isUserLoading, user, product]);
    useEffect(() => {
        if (navIsOwner && productId) {
            setBuyAction({ onBuy: () => {}, disabled: false, editHref: `/sell/create?edit=${productId}` });
            return () => setBuyAction(null);
        }
        if (!navBuyable) { setBuyAction(null); return; }
        setBuyAction({ onBuy: () => buyNowRef.current(), disabled: navBuyDisabled });
        return () => setBuyAction(null);
    }, [navIsOwner, productId, navBuyable, navBuyDisabled, setBuyAction]);

    if (isLoading && !product) {
        return (
            <div className="container mx-auto px-4 py-8">
                <Skeleton className="h-10 w-24 mb-6" />
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-start">
                    <Skeleton className="aspect-[5/7] rounded-2xl mb-4" />
                    <div className="space-y-6">
                        <Skeleton className="h-4 w-1/4" />
                        <Skeleton className="h-9 w-3/4" />
                        <Skeleton className="h-10 w-1/3" />
                        <Skeleton className="h-20 w-full" />
                    </div>
                </div>
            </div>
        );
    }

    if (!product) return null;

    // Helper to get formatted date relative to now
    const getRelativeTime = (date: any) => {
        if (!date) return '';
        const d = safeDate(date);
        if (!d) return '';
        const now = new Date();
        const diffInSeconds = Math.floor((now.getTime() - d.getTime()) / 1000);

        if (diffInSeconds < 60) return `Just now`;
        if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} mins ago`;
        if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hours ago`;
        return `${Math.floor(diffInSeconds / 86400)} days ago`;
    };

    const getEbayQuery = () => {
        const parts = [];
        const title = product.title || '';
        const year = product.year?.toString() || '';
        const manufacturer = product.manufacturer || '';

        if (year && !title.startsWith(year)) parts.push(year);
        if (manufacturer && !title.toLowerCase().includes(manufacturer.toLowerCase())) parts.push(manufacturer);
        parts.push(title);
        return parts.join(' ');
    };

    const canManageListing = isSuperAdmin || Boolean(user?.uid && product?.sellerId === user.uid);
    const adminTitleActions = canManageListing ? (
        <div className="flex items-center gap-1 shrink-0">
            <Button type="button" size="icon" variant="outline" className="h-8 w-8 rounded-full text-blue-600" title="Export to Facebook" aria-label="Export to Facebook" onClick={() => setIsFbExportOpen(true)} data-testid="admin-export-facebook">
                <Facebook className="h-3.5 w-3.5" />
            </Button>
            <Button
                type="button"
                size="icon"
                variant={isInlineEditing ? 'default' : 'outline'}
                className="h-8 w-8 rounded-full"
                title="Quick edit on page"
                aria-label="Edit listing on page"
                onClick={() => setIsInlineEditing((prev) => !prev)}
                data-testid="admin-edit-listing"
            >
                <Pencil className="h-3.5 w-3.5" />
            </Button>
            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button size="icon" variant="outline" className="h-8 w-8 rounded-full border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700" disabled={isDeleting} title="Delete listing" aria-label="Delete listing" data-testid="admin-delete-listing">
                        {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this listing?</AlertDialogTitle>
                        <AlertDialogDescription>
                            &ldquo;{product?.title || initialProduct.title}&rdquo; will be removed from the site and the seller notified.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2">
                        <AlertDialogCancel className="h-11">Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDelete} className="h-11 bg-red-600 hover:bg-red-700">Delete</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    ) : null;

    const renderListingShareActions = () => (
        <div className="flex items-center justify-end gap-1" data-testid="listing-share-actions">
            <Button variant="ghost" size="icon" onClick={toggleFavorite} aria-label={isFavorited ? "Remove from favourites" : "Add to favourites"} aria-pressed={isFavorited} className={cn("rounded-full hover:bg-red-50", isFavorited && "text-red-500 bg-red-50")}>
                <Heart className={cn("h-6 w-6", isFavorited && "fill-current")} />
            </Button>
            <WatchPriceButton productId={product.id} sellerId={product.sellerId} available={product.status === 'available' && (product as any).isDraft !== true} />

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="rounded-full hover:bg-orange-50 text-orange-700" title="Share to Facebook" aria-label="Share to Facebook">
                        {isPostingFB ? <Loader2 className="h-6 w-6 animate-spin" /> : <Share2 className="h-6 w-6" />}
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem onClick={() => handleShare('fb')} className="cursor-pointer">
                        Post to Profile Feed
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleMarketplaceShare} className="cursor-pointer">
                        Create Marketplace Listing
                    </DropdownMenuItem>
                    {canManageListing && (
                        <DropdownMenuItem onClick={() => setIsFbExportOpen(true)} className="cursor-pointer font-medium" data-testid="share-export-facebook">
                            Export to Facebook (photos + text)
                        </DropdownMenuItem>
                    )}
                    {(isSuperAdmin || user?.uid === product.sellerId) && (
                        <DropdownMenuItem onClick={handleOfficialFBPost} className="cursor-pointer text-orange-700 font-medium">
                            Send to Benched Page
                        </DropdownMenuItem>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>

            <Button variant="ghost" size="icon" onClick={() => handleShare('ig')} className="rounded-full hover:bg-pink-50 text-pink-600" title="Copy Link for Instagram" aria-label="Copy link for Instagram">
                <ExternalLink className="h-6 w-6" />
            </Button>
        </div>
    );

    return (
        <main className="min-h-screen bg-background pb-36 lg:pb-16">
            {canManageListing && product && (
                <FacebookExportDialog product={product as any} open={isFbExportOpen} onOpenChange={setIsFbExportOpen} />
            )}
            <Dialog open={isSafetyModalOpen} onOpenChange={setIsSafetyModalOpen}>
                <DialogContent className="sm:max-w-md bg-white border-0 shadow-2xl rounded-3xl">
                    <DialogHeader className="text-center pt-4">
                        <div className="mx-auto w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mb-4">
                            <ShieldCheck className="h-8 w-8 text-amber-600" />
                        </div>
                        <DialogTitle className="text-2xl font-black text-slate-900">Safety First</DialogTitle>
                        <DialogDescription className="text-slate-500 font-medium">
                            To keep our community safe, please follow these guidelines for local collection:
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="flex gap-3 items-start bg-slate-50 p-4 rounded-2xl">
                            <div className="w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 font-bold text-xs">1</div>
                            <p className="text-sm text-slate-700">Meet in a <b>public, well-lit place</b> (e.g., a Police Station lobby or busy cafe).</p>
                        </div>
                        <div className="flex gap-3 items-start bg-slate-50 p-4 rounded-2xl">
                            <div className="w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 font-bold text-xs">2</div>
                            <p className="text-sm text-slate-700">Thoroughly <b>inspect the item</b> before handing over any cash.</p>
                        </div>
                        <div className="flex gap-3 items-start bg-slate-50 p-4 rounded-2xl">
                            <div className="w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 font-bold text-xs">3</div>
                            <p className="text-sm text-slate-700">By proceeding, you agree to place a <b>5-minute hold</b> on this item.</p>
                        </div>
                    </div>
                    <DialogFooter className="sm:justify-center">
                        <Button 
                            className="w-full h-12 rounded-2xl bg-card text-foreground font-bold text-lg"
                            onClick={handleRevealContact}
                            disabled={isEnquiring}
                        >
                            {isEnquiring ? <Loader2 className="h-5 w-5 animate-spin" /> : "I Understand, Proceed"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog open={isGuestVerificationOpen} onOpenChange={setIsGuestVerificationOpen}>
                <DialogContent className="sm:max-w-md bg-white border-0 shadow-2xl rounded-3xl">
                    <DialogHeader className="text-center pt-4">
                        <div className="mx-auto w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mb-4">
                            <Mail className="h-8 w-8 text-orange-700" />
                        </div>
                        <DialogTitle className="text-2xl font-black text-slate-900">Guest Verification</DialogTitle>
                        <DialogDescription className="text-slate-500 font-medium">
                            Verify your email to contact the seller.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="guest-email" className="text-sm font-bold ml-1 text-slate-700">Your Email</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="guest-email"
                                    placeholder="your@email.com"
                                    value={guestEmail}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGuestEmail(e.target.value)}
                                    className="rounded-xl h-12 border-slate-200"
                                />
                                <Button 
                                    variant="outline" 
                                    className="rounded-xl h-12 px-4 whitespace-nowrap border-2 font-bold"
                                    onClick={handleSendGuestCode}
                                    disabled={verifyingGuest}
                                >
                                    Get Code
                                </Button>
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="guest-code" className="text-sm font-bold ml-1 text-slate-700">Verification Code</Label>
                            <Input
                                id="guest-code"
                                placeholder="5-digit code"
                                value={guestCode}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGuestCode(e.target.value)}
                                className="rounded-xl h-12 border-slate-200 text-center text-xl font-bold tracking-widest"
                                maxLength={5}
                            />
                        </div>
                        <p className="text-[10px] text-muted-foreground text-center font-medium leading-relaxed">
                            By verifying, you agree to our terms. This interaction will be logged for safety.
                        </p>
                    </div>
                    <DialogFooter className="sm:justify-center">
                        <Button 
                            className="w-full h-12 rounded-2xl bg-card text-foreground font-bold text-lg hover:bg-muted transition-all active:scale-[0.98]"
                            onClick={handleGuestVerifyAndReveal}
                            disabled={verifyingGuest || !guestEmail || !guestCode}
                        >
                            {verifyingGuest ? <Loader2 className="h-5 w-5 animate-spin" /> : "Verify & Reveal Phone"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <div className="max-w-[1440px] mx-auto px-4 pt-1 md:pt-2 lg:pt-3">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-8 items-start">
                    {/* Left Column: Back + Breadcrumbs, Gallery */}
                    <div className="space-y-2 lg:space-y-3 min-w-0">
                        {/* Header Row: Back button next to the breadcrumbs */}
                        <div className="flex items-center gap-1 sm:gap-3">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-gray-500 hover:text-gray-900 dark:hover:text-white shrink-0 -ml-3 sm:ml-0 h-8 px-2"
                                onClick={() => router.back()}
                            >
                                <ChevronLeft className="h-4 w-4 mr-1" />
                                Back
                            </Button>
                            <span className="text-foreground/30 hidden sm:inline" aria-hidden>|</span>
                            <nav className="flex items-center gap-2 text-sm font-medium text-gray-500 whitespace-nowrap overflow-x-auto min-w-0" aria-label="Breadcrumb">
                                <Link href={isCoinListing(product) ? '/coins' : '/'} className="hover:text-primary transition-colors">Home</Link>
                                <span className="text-foreground/80">/</span>
                                {isCoinListing(product) ? (
                                    <Link href="/coins/browse" className="hover:text-primary transition-colors">
                                        {product.category}
                                    </Link>
                                ) : isPokemonListing(product) ? (
                                    <Link href="/pokemon" className="hover:text-primary transition-colors">
                                        Pokémon &amp; trading cards
                                    </Link>
                                ) : (
                                    <Link href={product.category === 'Collector Cards' ? '/cards' : `/browse?category=${encodeURIComponent(product.category)}`} className="hover:text-primary transition-colors">
                                        {product.category}
                                    </Link>
                                )}
                                {product.subCategory && (
                                    <>
                                        <span className="text-foreground/80">/</span>
                                        <span className="text-gray-900 dark:text-gray-100">{product.subCategory}</span>
                                    </>
                                )}
                            </nav>
                            <ListingSequenceNav productId={productId} className="hidden md:flex ml-auto shrink-0" />
                        </div>

                        {/* Image Gallery */}
                        {/* Phones keep a capped, centred photo; desktop gets the full 50% column with thumbnails beside the photo */}
                        <div className="w-full mx-auto md:max-w-[420px] lg:max-w-none lg:mx-0 rounded-2xl">
                            <ProductImageGallery
                                images={galleryImages}
                                imageFocalPoints={product.imageFocalPoints}
                                title={product.title}
                                isCard={product.category === 'Collector Cards'}
                                category={product.category}
                                condition={product.condition}
                                imageAltTexts={product.imageAltTexts}
                                thumbnailsSide
                                mobileTitle={
                                    <h2 className="text-base font-extrabold leading-tight text-gray-900 dark:text-white line-clamp-2" data-testid="mobile-listing-title">
                                        {product.title}
                                    </h2>
                                }
                            />
                        </div>

                        {/* Mobile Product Header (Title/Price) */}
                        <div className="lg:hidden">
                            <ProductHeaderInfo
                                headingAs="h2"
                                mobileLayout
                                product={product}
                                seller={seller}
                                recentViews={recentViews}
                                user={user}
                                priceActions={adminTitleActions}
                            />
                        </div>
                    </div>

                    {/* Right Column: Buy Box (starts level with the Back/breadcrumb row) */}
                    <div className="relative min-w-0">
                        <div className="space-y-4">
                            <div className="lg:flex lg:flex-col bg-white dark:bg-gray-800 rounded-3xl p-3 md:p-5 lg:p-6 border border-gray-100 dark:border-gray-700 shadow-xl shadow-primary/5">

                                {/* Desktop Product Header (Title/Price) */}
                                <div className="hidden lg:block">
                                    <ProductHeaderInfo
                                        product={product}
                                        seller={seller}
                                        recentViews={recentViews}
                                        user={user}
                                        titleActions={renderListingShareActions()}
                                        priceActions={adminTitleActions}
                                    />
                                </div>
                                <ProductBundleOffers product={product} />

                                <div className="lg:order-2">
                                    {/* Consolidated Product Description & Specs inside compact Tabs */}
                                    <div className="pt-2 mt-0 md:pt-4 md:mt-4 border-t-0 md:border-t border-gray-100 dark:border-gray-700">
                                        <Tabs defaultValue="details" className="w-full">
                                            <TabsList className="grid grid-cols-2 w-full mb-3 bg-gray-100 dark:bg-gray-900/60 p-1 rounded-xl">
                                                <TabsTrigger value="details" className="text-xs font-bold py-1.5 rounded-lg data-[state=active]:bg-white dark:data-[state=active]:bg-gray-800 data-[state=active]:shadow-sm">
                                                    Listing Details
                                                </TabsTrigger>
                                                <TabsTrigger value="specs" className="text-xs font-bold py-1.5 rounded-lg data-[state=active]:bg-white dark:data-[state=active]:bg-gray-800 data-[state=active]:shadow-sm">
                                                    Specifications
                                                </TabsTrigger>
                                            </TabsList>

                                            <TabsContent value="details" className="space-y-3 mt-0 focus-visible:outline-none">
                                                <div className="flex items-center gap-2 mb-1.5">
                                                    <Badge variant="secondary" className="bg-primary/10 text-primary hover:bg-primary/20 border-0 font-bold uppercase tracking-wider text-[10px]">
                                                        {product.condition}
                                                    </Badge>
                                                    {/* The sneaker/card condition guide doesn't apply to coins and bullion. */}
                                                    {!isCoinListing(product) && <ConditionGuide />}
                                                </div>
                                                <div className="max-h-[140px] overflow-y-auto pr-1 text-gray-600 dark:text-gray-400 leading-relaxed text-xs space-y-2">
                                                    {product.seoDescription && (
                                                        <div className="prose dark:prose-invert max-w-none text-gray-700 dark:text-gray-300 font-medium pb-2 border-b border-dashed border-gray-100 dark:border-gray-800">
                                                            <p className="whitespace-pre-line">{product.seoDescription}</p>
                                                        </div>
                                                    )}
                                                    <div>
                                                        {product.seoDescription && <span className="block text-[10px] uppercase tracking-wider font-bold text-muted-foreground dark:text-slate-500 mb-0.5">Seller Notes:</span>}
                                                        <p className="whitespace-pre-line">
                                                            {product.description}
                                                        </p>
                                                    </div>
                                                </div>
                                            </TabsContent>

                                            <TabsContent value="specs" className="mt-0 focus-visible:outline-none">
                                                {isCoinListing(product) ? (
                                                    <div className="max-h-[200px] overflow-y-auto pr-1" data-testid="coin-specs">
                                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                                            {coinSpecRows(product as any).map((row) => {
                                                                const inner = (
                                                                    <>
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5 group-hover:text-primary/70 transition-colors">{row.label}</span>
                                                                        <span className="font-bold flex items-center gap-1 text-slate-900 dark:text-slate-100 truncate" title={row.value}>
                                                                            <span className="truncate">{row.value}</span>
                                                                            {row.href && <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />}
                                                                        </span>
                                                                    </>
                                                                );
                                                                return row.href ? (
                                                                    <Link key={row.label} href={row.href} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl hover:bg-primary/5 hover:text-primary transition-all group block">{inner}</Link>
                                                                ) : (
                                                                    <div key={row.label} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl">{inner}</div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ) : (() => {
                                                    const getSiloRoute = (cat: string, type: 'category' | 'subcategory' | 'brand' | 'model' | 'year', value?: string) => {
                                                        let basePath = '/browse';
                                                        if (cat === 'Sneakers') basePath = '/shoes';
                                                        else if (cat === 'Collector Cards') basePath = '/cards';
                                                        else if (cat === 'Coins') basePath = '/coins';

                                                        if (!value) return basePath;

                                                        const encodedValue = encodeURIComponent(value);
                                                        if (type === 'subcategory') return `${basePath}?subCategory=${encodedValue}`;
                                                        if (type === 'brand') return `${basePath}?brand=${encodedValue}`;
                                                        if (type === 'model') return `${basePath}?q=${encodedValue}`;
                                                        if (type === 'year') return `${basePath}?year=${encodedValue}`;
                                                        return basePath;
                                                    };

                                                    return (
                                                        <div className="max-h-[160px] overflow-y-auto pr-1">
                                                            <div className="grid grid-cols-2 gap-2 text-xs">
                                                                <Link href={getSiloRoute(product.category, 'category')} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl hover:bg-primary/5 hover:text-primary transition-all group block">
                                                                    <span className="text-gray-500 block text-[10px] mb-0.5 group-hover:text-primary/70 transition-colors">Category</span>
                                                                    <span className="font-bold flex items-center gap-1 text-slate-900 dark:text-slate-100 truncate">
                                                                        {product.category}
                                                                        <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                                                    </span>
                                                                </Link>
                                                                {product.subCategory && (
                                                                    <Link href={getSiloRoute(product.category, 'subcategory', product.subCategory)} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl hover:bg-primary/5 hover:text-primary transition-all group block">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5 group-hover:text-primary/70 transition-colors">Sub-Category</span>
                                                                        <span className="font-bold flex items-center gap-1 text-slate-900 dark:text-slate-100 truncate">
                                                                            {product.subCategory}
                                                                            <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                                                        </span>
                                                                    </Link>
                                                                )}
                                                                {(product.brand || product.manufacturer) && (
                                                                    <Link href={getSiloRoute(product.category, 'brand', product.brand || product.manufacturer)} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl hover:bg-primary/5 hover:text-primary transition-all group block">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5 group-hover:text-primary/70 transition-colors">Brand</span>
                                                                        <span className="font-bold flex items-center gap-1 text-slate-900 dark:text-slate-100 truncate">
                                                                            {product.brand || product.manufacturer}
                                                                            <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                                                        </span>
                                                                    </Link>
                                                                )}
                                                                {product.size && (
                                                                    <div className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl flex items-center justify-between">
                                                                        <div>
                                                                            <span className="text-gray-500 block text-[10px] mb-0.5">{isShoeListing ? 'Size (US Men)' : 'Size'}</span>
                                                                            <span className="font-bold text-primary">{product.size}</span>
                                                                        </div>
                                                                        {isShoeListing && <SizeChart brand={product.brand?.toLowerCase()} />}
                                                                    </div>
                                                                )}
                                                                {product.model && (
                                                                    <Link href={getSiloRoute(product.category, 'model', product.model)} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl hover:bg-primary/5 hover:text-primary transition-all group block">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5 group-hover:text-primary/70 transition-colors">Model</span>
                                                                        <span className="font-bold truncate flex items-center gap-1 text-slate-900 dark:text-slate-100" title={product.model}>
                                                                            <span className="truncate">{product.model}</span>
                                                                            <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                                                        </span>
                                                                    </Link>
                                                                )}
                                                                {product.styleCode && (
                                                                    <div className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5">Style Code</span>
                                                                        <span className="font-bold truncate">{product.styleCode}</span>
                                                                    </div>
                                                                )}
                                                                {product.colorway && (
                                                                    <div className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl col-span-2">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5">Colorway</span>
                                                                        <span className="font-bold">{product.colorway}</span>
                                                                    </div>
                                                                )}
                                                                {product.gradingCompany && product.gradingCompany !== 'Raw' && (
                                                                    <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/40 p-2.5 rounded-xl col-span-2">
                                                                        <div className="flex items-center justify-between">
                                                                            <div>
                                                                                <span className="text-amber-800 dark:text-amber-300 block text-[10px] font-semibold uppercase tracking-wider mb-0.5">
                                                                                    Graded Slab ({product.gradingCompany})
                                                                                </span>
                                                                                <div className="flex items-center gap-2">
                                                                                    <span className="text-sm font-black text-amber-950 dark:text-amber-100">
                                                                                        Grade: {product.grade || 'Not listed'}
                                                                                    </span>
                                                                                    {product.certNumber && (
                                                                                        <span className="text-[10px] text-muted-foreground font-mono">
                                                                                            #{product.certNumber}
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                        {product.certNumber && product.gradingCompany === 'PSA' && (
                                                                            <PsaCertBadge
                                                                                certNumber={product.certNumber}
                                                                                productId={product.id}
                                                                                canTriggerLookup={Boolean(isSuperAdmin || (user?.uid && user.uid === product.sellerId))}
                                                                            />
                                                                        )}
                                                                    </div>
                                                                )}
                                                                {product.cardNumber && (
                                                                    <div className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5">Card #</span>
                                                                        <span className="font-bold">{product.cardNumber}</span>
                                                                    </div>
                                                                )}
                                                                {tcgSpecRows(product as any).map((row) => (
                                                                    <div key={row.label} className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl" data-testid="tcg-spec">
                                                                        <span className="text-gray-500 block text-[10px] mb-0.5">{row.label}</span>
                                                                        <span className="font-bold block truncate" title={row.value}>{row.value}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    );
                                                })()}
                                            </TabsContent>
                                        </Tabs>
                                    </div>

                                <MarketIndexWidget
                                    currentPrice={product.price}
                                    marketValue={product.marketValue}
                                    marketData={product.marketData}
                                    category={product.category}
                                    condition={product.condition}
                                    brand={product.brand}
                                />
                                
                                <div className="mt-6 mb-6">
                                    {provenanceData?.hasSufficientData && (
                                        <ProvenanceLedger data={provenanceData} />
                                    )}
                                </div>
                                </div>

                                <div className="space-y-4 lg:order-1 lg:mt-3">
                                    {canManageListing && isInlineEditing && (
                                        <InlineListingEditor
                                            product={{ ...product, id: product.id || String(productId) }}
                                            isAdmin={isSuperAdmin || hasAdminRole}
                                            fullEditHref={isCoinListing(product) ? `/coins/sell?edit=${productId}` : `/sell/create?edit=${productId}`}
                                            onClose={() => setIsInlineEditing(false)}
                                            onSaved={() => {
                                                router.refresh();
                                            }}
                                        />
                                    )}
                                    {canManageListing && !isInlineEditing && (
                                        <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                                            <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                                <Lock className="h-3.5 w-3.5 text-primary shrink-0" />
                                                {product.floorPrice ? (
                                                    <span>
                                                        Your Minimum Offer:{' '}
                                                        <span className="font-black text-primary">${formatPrice(product.floorPrice)}</span>
                                                        <span className="ml-1 text-[10px] font-normal text-muted-foreground">(private)</span>
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-foreground">No minimum offer set</span>
                                                )}
                                            </div>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-7 px-2.5 text-[11px] font-bold"
                                                onClick={() => setIsInlineEditing(true)}
                                            >
                                                Quick Edit
                                            </Button>
                                        </div>
                                    )}
                                    {/* Stock Status */}
                                    {(!product.quantity || product.quantity === 0) && (
                                        <div className="mb-4 flex items-center gap-3 border border-destructive/20 bg-destructive/5 text-destructive p-4 rounded-lg">
                                            <AlertCircle className="h-4 w-4" />
                                            <p className="font-bold text-sm">Out of Stock</p>
                                        </div>
                                    )}

                                    {/* Main Buy Actions */}
                                    {(!product.isReverseBidding || user?.uid === product.sellerId) && (
                                        <div className="space-y-3">
                                            {!product.isUntimed && (product.quantity || 0) > 0 && (() => {
                                                // safeDate-based: the server-rendered product carries a plain { seconds } object, not a Timestamp.
                                                const holdExpiresAt = contactHoldEndsAt(product);
                                                const isCurrentlyHeld = !!holdExpiresAt && holdExpiresAt > new Date();
                                                const heldByMe = (product as any).heldBy === user?.uid;
                                                const reason = (product as any).holdReason;

                                                if (isCurrentlyHeld && !heldByMe) {
                                                    return (
                                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl text-center">
                                                            <p className="text-slate-800 font-bold text-sm flex items-center justify-center gap-2">
                                                                <Clock className="h-4 w-4" /> Temporarily Reserved
                                                            </p>
                                                            <p className="text-slate-500 text-[10px] uppercase tracking-wider font-black">
                                                                {reason === 'negotiation' ? 'Under negotiation' : 'A buyer is contacting the seller'}
                                                            </p>
                                                        </div>
                                                    );
                                                }

                                                if (isReservedForBuyer(product as any, undefined, cartHoldId(user?.uid))) {
                                                    return (
                                                        <div className="space-y-1 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-center" data-testid="listing-reserved">
                                                            <p className="flex items-center justify-center gap-2 text-sm font-bold text-amber-900">
                                                                <Clock className="h-4 w-4" /> Reserved
                                                            </p>
                                                            <p className="text-xs text-amber-800">The seller has accepted another buyer&apos;s request. If it falls through, it goes back on sale.</p>
                                                        </div>
                                                    );
                                                }

                                                if (isOnCheckoutHold(product as any, undefined, cartHoldId(user?.uid))) {
                                                    return (
                                                        <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-center" data-testid="listing-on-hold">
                                                            <p className="flex items-center justify-center gap-2 text-sm font-bold text-amber-900">
                                                                <Clock className="h-4 w-4" /> On hold
                                                            </p>
                                                            <p className="text-xs text-amber-800">
                                                                Another buyer has until{' '}
                                                                <HoldCountdown compact expiresAt={holdEndsAt(product as any, undefined, cartHoldId(user?.uid))} onExpire={() => setHoldTick((n) => n + 1)} />{' '}
                                                                to pay. If they don&apos;t, it goes back on sale.
                                                            </p>
                                                        </div>
                                                    );
                                                }

                                                const isPending = (product as any).enquiryStatus === 'pending';

                                                if (isPending) {
                                                    return (
                                                        <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl text-center">
                                                            <p className="text-amber-800 font-bold text-sm">Under Offer</p>
                                                            <p className="text-amber-700 text-[10px] uppercase tracking-wider font-black">Seller is finalising a deal</p>
                                                        </div>
                                                    );
                                                }

                                                if (isCurrentlyHeld && !heldByMe) {
                                                    return (
                                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl text-center">
                                                            <p className="text-slate-800 font-bold text-sm flex items-center justify-center gap-2">
                                                                <Clock className="h-4 w-4" /> Temporarily Reserved
                                                            </p>
                                                            <p className="text-slate-500 text-[10px] uppercase tracking-wider font-black">A buyer is contacting the seller</p>
                                                        </div>
                                                    );
                                                }

                                                return (
                                                    <div className="space-y-3 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-2">
                                                        {product.externalUrl ? (
                                                            <div className="space-y-3">
                                                                <Button
                                                                    className="w-full h-14 text-lg font-bold rounded-2xl shadow-lg shadow-orange-600/25 bg-gradient-to-r from-orange-600 to-orange-600 hover:from-orange-700 hover:to-orange-700 text-white transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                                                                    onClick={() => {
                                                                        let url = product.externalUrl!.trim();
                                                                        if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
                                                                        window.open(url, '_blank', 'noopener,noreferrer');
                                                                    }}
                                                                >
                                                                    <ExternalLink className="h-5 w-5" />
                                                                    Message / Buy on Facebook
                                                                </Button>

                                                                <div className="flex items-center justify-center gap-1.5 text-xs text-orange-700 font-semibold bg-orange-500/10 border border-orange-500/20 p-3 rounded-2xl text-center">
                                                                    <Badge className="bg-primary text-primary-foreground text-[9px] font-black uppercase px-1.5 py-0.5">Facebook</Badge>
                                                                    Opens seller listing in a new window
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <>
                                                                <Button
                                                                    className="w-full h-14 text-lg lg:h-9 lg:text-sm lg:rounded-xl font-bold rounded-2xl shadow-lg shadow-orange-600/25 bg-primary hover:bg-primary/90 text-primary-foreground transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                                                                    onClick={handleBuyNow}
                                                                >
                                                                    <ShoppingCart className="h-5 w-5" />
                                                                    Buy Now
                                                                </Button>
                                                                {requestCount > 0 && user?.uid !== product.sellerId && (
                                                                    <p className="text-center text-xs font-semibold text-muted-foreground lg:col-span-2 lg:order-last" data-testid="listing-request-count">
                                                                        {requestCount} {requestCount === 1 ? 'request' : 'requests'} with the seller
                                                                    </p>
                                                                )}

                                                                <Button
                                                                    variant="outline"
                                                                    className="w-full h-14 text-lg lg:h-9 lg:text-sm lg:rounded-xl lg:border font-bold rounded-2xl border-2 border-primary/20 hover:bg-primary/5 gap-2"
                                                                    onClick={handleStartConversation}
                                                                >
                                                                    <MessageSquare className="h-5 w-5" />
                                                                    Message Seller
                                                                </Button>

                                                            </>
                                                        )}


                                                        {product.isNegotiable !== false && !product.externalUrl && (
                                                            <OfferModal
                                                                product={product}
                                                                user={user}
                                                                payIdReady={seller ? !!seller.payIdReady : true}
                                                                trigger={
                                                                    <Button
                                                                        variant="outline"
                                                                        className="w-full h-14 text-lg lg:h-9 lg:text-sm lg:rounded-xl lg:border font-bold rounded-2xl border-2 border-primary/20 hover:bg-primary/5 gap-2"
                                                                    >
                                                                        <DollarSign className="h-5 w-5" />
                                                                        Make an Offer
                                                                    </Button>
                                                                }
                                                            />
                                                        )}

                                                        <Button
                                                            variant="secondary"
                                                            className="w-full h-14 text-lg lg:h-9 lg:text-sm lg:rounded-xl font-bold rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                                                            asChild
                                                        >
                                                            <a
                                                                href={`https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(getEbayQuery())}&LH_Sold=1&LH_Complete=1`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                            >
                                                                <ExternalLink className="h-5 w-5" />
                                                                See Comps (eBay)
                                                            </a>
                                                        </Button>

                                                        {(isPhoneRevealed || (isCurrentlyHeld && heldByMe)) && (
                                                            <div className="lg:col-span-2 lg:order-last bg-orange-50 dark:bg-orange-900/20 border border-orange-100 dark:border-orange-800 p-4 rounded-2xl animate-in fade-in slide-in-from-top-2">
                                                                <p className="text-orange-900 dark:text-orange-100 font-bold text-sm mb-1 flex justify-between items-center">
                                                                    <span>Next Steps:</span>
                                                                    {isCurrentlyHeld && (
                                                                        <Badge variant="secondary" className="bg-orange-100 text-orange-700 text-[10px] font-black">
                                                                            HOLD ACTIVE
                                                                        </Badge>
                                                                    )}
                                                                </p>
                                                                <p className="text-orange-700 dark:text-orange-300 text-xs leading-relaxed mb-3">
                                                                    Call or SMS the seller to arrange payment and delivery. When you meet, show them this QR code to finalize the sale.
                                                                </p>
                                                                
                                                                <div className="bg-white p-3 rounded-xl mb-3 flex flex-col items-center gap-2">
                                                                    <QRCodeCanvas 
                                                                        value={heldContact?.proofOfSaleUrl || `${window.location.origin}/seller/dashboard`}
                                                                        size={120}
                                                                        level="H"
                                                                    />
                                                                    <span className="text-[9px] font-black uppercase text-muted-foreground">Proof of Sale</span>
                                                                </div>

                                                                <Button className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold h-10 rounded-xl" asChild>
                                                                    <a href={`tel:${heldContact?.phone || ''}`}>
                                                                        Call Seller Now
                                                                    </a>
                                                                </Button>
                                                            </div>
                                                        )}

                                                        <p className="text-[10px] text-center text-muted-foreground font-medium uppercase tracking-widest lg:col-span-2">
                                                            Pay the seller directly by PayID or cash on pickup.
                                                        </p>
                                                    </div>
                                                );
                                            })()}

                                            <div className="flex justify-center lg:hidden mt-2">
                                                {renderListingShareActions()}
                                            </div>
                                        </div>
                                    )}

                                {/* Controls (eBay Search / Admin Delete) */}
                                <div className="lg:order-2 flex justify-center w-full gap-2 mt-4 text-sm whitespace-nowrap overflow-x-auto pb-1">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 text-orange-700 hover:bg-orange-50 gap-1 font-bold"
                                        asChild
                                    >
                                        <a
                                            href={`https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(getEbayQuery())}&LH_Sold=1&LH_Complete=1`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            <ExternalLink className="h-4 w-4" /> eBay Sold Items
                                        </a>
                                    </Button>
                                    {isSuperAdmin && (
                                        <>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setIsGradeModalOpen(true)}
                                                className="h-9 px-3 rounded-xl border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 font-bold gap-1.5"
                                            >
                                                <Sparkles className="h-4 w-4" />
                                                {isShoeListing ? 'Shoe Check (0–10)' : 'Grade Check (0–10)'}
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setIsTransferModalOpen(true)}
                                                className="h-9 px-3 rounded-xl font-bold gap-1.5"
                                            >
                                                <ArrowRightLeft className="h-4 w-4" />
                                                Transfer
                                            </Button>
                                            <TransferListingsModal
                                                open={isTransferModalOpen}
                                                onClose={() => setIsTransferModalOpen(false)}
                                                productIds={[product.id]}
                                                label={product.title}
                                                onTransferred={() => router.refresh()}
                                            />
                                            {!isShoeListing && savedGradeCheck && (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsGradeModalOpen(true)}
                                                    title="View saved AI Grade Check report"
                                                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-black hover:bg-emerald-500/20 transition-colors"
                                                >
                                                    <span>{savedGradeCheck.overallGrade}/10</span>
                                                    <span className="font-semibold opacity-80">· {savedGradeCheck.gradeLabel}</span>
                                                </button>
                                            )}
                                            {isShoeListing && savedShoeCheck && (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsGradeModalOpen(true)}
                                                    title="View saved AI Shoe Check report"
                                                    className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-black transition-colors ${
                                                        savedShoeCheck.authenticityRisk === 'high'
                                                            ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20'
                                                            : savedShoeCheck.authenticityRisk === 'medium'
                                                                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                                                                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                                                    }`}
                                                >
                                                    <span>{savedShoeCheck.conditionScore}/10</span>
                                                    <span className="font-semibold opacity-80">
                                                        · {savedShoeCheck.authenticityRisk === 'high' ? 'High Risk' : savedShoeCheck.authenticityRisk === 'medium' ? 'Inspect' : 'Low Risk'}
                                                    </span>
                                                </button>
                                            )}
                                            {product.imageUrls?.[0] && (
                                                isShoeListing ? (
                                                    <AdminShoeCheckModal
                                                        open={isGradeModalOpen}
                                                        onClose={() => setIsGradeModalOpen(false)}
                                                        productId={product.id}
                                                        title={product.title}
                                                        brand={product.brand}
                                                        imageUrls={product.imageUrls}
                                                        initialResult={savedShoeCheck}
                                                        onSaved={(res) => setSavedShoeCheck(res)}
                                                    />
                                                ) : (
                                                    <AdminCardGradeModal
                                                        open={isGradeModalOpen}
                                                        onClose={() => setIsGradeModalOpen(false)}
                                                        productId={product.id}
                                                        title={product.title}
                                                        frontImageUrl={product.imageUrls[0]}
                                                        backImageUrl={product.imageUrls[1] ?? null}
                                                        initialResult={savedGradeCheck}
                                                        onSaved={(res) => setSavedGradeCheck(res)}
                                                    />
                                                )
                                            )}
                                            <Dialog open={isAdminCategoryOpen} onOpenChange={setIsAdminCategoryOpen}>
                                                <DialogContent className="sm:max-w-md bg-white dark:bg-slate-900 border-0 shadow-2xl rounded-3xl">
                                                    <DialogHeader className="pt-4">
                                                        <DialogTitle className="text-2xl font-black text-slate-900 dark:text-white">Edit Product Category</DialogTitle>
                                                        <DialogDescription className="text-slate-500 font-medium">
                                                            Modify category and subcategory for this listing across the platform.
                                                        </DialogDescription>
                                                    </DialogHeader>
                                                    <div className="space-y-4 py-4 text-left">
                                                        <div className="space-y-2">
                                                            <label className="text-sm font-bold ml-1 text-slate-700 dark:text-slate-300">Category</label>
                                                            <select
                                                                value={adminSelectedCategory}
                                                                onChange={(e) => {
                                                                    const newCat = e.target.value;
                                                                    setAdminSelectedCategory(newCat);
                                                                    // Reset subcategory to first available option or empty
                                                                    const subOptions = (ADMIN_CATEGORIES as any)[newCat] || [];
                                                                    setAdminSelectedSubCategory(subOptions[0] || '');
                                                                }}
                                                                className="w-full rounded-xl h-12 border border-slate-200 dark:border-slate-800 px-3 bg-white dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/20"
                                                            >
                                                                {Object.keys(ADMIN_CATEGORIES).map((cat) => (
                                                                    <option key={cat} value={cat}>{cat}</option>
                                                                ))}
                                                            </select>
                                                        </div>

                                                        <div className="space-y-2">
                                                            <label className="text-sm font-bold ml-1 text-slate-700 dark:text-slate-300">Sub-Category</label>
                                                            <select
                                                                value={adminSelectedSubCategory}
                                                                onChange={(e) => setAdminSelectedSubCategory(e.target.value)}
                                                                className="w-full rounded-xl h-12 border border-slate-200 dark:border-slate-800 px-3 bg-white dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/20"
                                                            >
                                                                <option value="">None / Other</option>
                                                                {((ADMIN_CATEGORIES as any)[adminSelectedCategory] || []).map((sub: string) => (
                                                                    <option key={sub} value={sub}>{sub}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    </div>
                                                    <DialogFooter className="sm:justify-center gap-2">
                                                        <Button
                                                            variant="outline"
                                                            onClick={() => setIsAdminCategoryOpen(false)}
                                                            className="flex-1 rounded-2xl h-12 font-bold"
                                                        >
                                                            Cancel
                                                        </Button>
                                                        <Button
                                                            className="flex-1 rounded-2xl h-12 bg-card hover:bg-muted dark:bg-slate-100 dark:hover:bg-slate-200 text-foreground dark:text-slate-900 font-bold"
                                                            onClick={handleUpdateCategory}
                                                            disabled={isSavingCategory}
                                                        >
                                                            {isSavingCategory ? <Loader2 className="h-5 w-5 animate-spin" /> : "Save Changes"}
                                                        </Button>
                                                    </DialogFooter>
                                                </DialogContent>
                                            </Dialog>

                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-8 text-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950/30 gap-1 font-bold"
                                                onClick={() => {
                                                    setAdminSelectedCategory(product?.category || initialProduct.category || 'Sneakers');
                                                    setAdminSelectedSubCategory(product?.subCategory || initialProduct.subCategory || '');
                                                    setIsAdminCategoryOpen(true);
                                                }}
                                            >
                                                <Store className="h-4 w-4" /> Edit Category
                                            </Button>

                                            <AlertDialog>
                                                <AlertDialogTrigger asChild>
                                                    <Button variant="ghost" size="sm" className="h-8 text-red-500 hover:bg-red-50 gap-1 font-bold">
                                                        <Trash2 className="h-4 w-4" /> Delete
                                                    </Button>
                                                </AlertDialogTrigger>
                                                <AlertDialogContent>
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle>Delete this product?</AlertDialogTitle>
                                                        <AlertDialogDescription>
                                                            This cannot be undone.
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter>
                                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                        <AlertDialogAction onClick={handleDelete} className="bg-red-600">Delete</AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        </>
                                    )}
                                </div>

                                {/* Public Read-Only Benched Condition Check (only shown when completed by Super Admin & score > 7.5) */}
                                {!isShoeListing && savedGradeCheck && Number(savedGradeCheck.overallGrade) > 7.5 && (
                                    <div className="mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5 text-xs">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wide text-[11px]">
                                                <ShieldCheck className="h-4 w-4 shrink-0" />
                                                Benched Visual Condition Check
                                            </div>
                                            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 font-black text-emerald-700 dark:text-emerald-300">
                                                {savedGradeCheck.overallGrade}/10 · {savedGradeCheck.gradeLabel}
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                            {savedGradeCheck.centering && (
                                                <div className="rounded-xl bg-background/80 border border-border/60 p-2 text-center">
                                                    <div className="text-[10px] text-muted-foreground font-semibold">Centering</div>
                                                    <div className="font-black text-foreground">{savedGradeCheck.centering.score}/10</div>
                                                </div>
                                            )}
                                            {savedGradeCheck.corners && (
                                                <div className="rounded-xl bg-background/80 border border-border/60 p-2 text-center">
                                                    <div className="text-[10px] text-muted-foreground font-semibold">Corners</div>
                                                    <div className="font-black text-foreground">{savedGradeCheck.corners.score}/10</div>
                                                </div>
                                            )}
                                            {savedGradeCheck.edges && (
                                                <div className="rounded-xl bg-background/80 border border-border/60 p-2 text-center">
                                                    <div className="text-[10px] text-muted-foreground font-semibold">Edges</div>
                                                    <div className="font-black text-foreground">{savedGradeCheck.edges.score}/10</div>
                                                </div>
                                            )}
                                            {savedGradeCheck.surface && (
                                                <div className="rounded-xl bg-background/80 border border-border/60 p-2 text-center">
                                                    <div className="text-[10px] text-muted-foreground font-semibold">Surface</div>
                                                    <div className="font-black text-foreground">{savedGradeCheck.surface.score}/10</div>
                                                </div>
                                            )}
                                        </div>
                                        <p className="text-[10px] text-muted-foreground">
                                            Visual condition estimate from listing photos only — not an official third-party grade.
                                        </p>
                                    </div>
                                )}

                                {isShoeListing && savedShoeCheck && Number(savedShoeCheck.conditionScore) > 7.5 && (
                                    <div className="mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5 text-xs">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div className="flex items-center gap-1.5 font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wide text-[11px]">
                                                <ShieldCheck className="h-4 w-4 shrink-0" />
                                                Benched Visual Condition Check
                                            </div>
                                            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 font-black text-emerald-700 dark:text-emerald-300">
                                                {savedShoeCheck.conditionScore}/10 · {savedShoeCheck.conditionLabel}
                                            </span>
                                        </div>
                                        {savedShoeCheck.conditionBreakdown && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <div className="rounded-xl bg-background/80 border border-border/60 p-2">
                                                    <div className="text-[10px] font-bold text-foreground">Uppers</div>
                                                    <p className="text-[11px] text-muted-foreground line-clamp-2">{savedShoeCheck.conditionBreakdown.uppers}</p>
                                                </div>
                                                <div className="rounded-xl bg-background/80 border border-border/60 p-2">
                                                    <div className="text-[10px] font-bold text-foreground">Midsole &amp; Outsole</div>
                                                    <p className="text-[11px] text-muted-foreground line-clamp-2">{savedShoeCheck.conditionBreakdown.midsoleOutsole}</p>
                                                </div>
                                            </div>
                                        )}
                                        <p className="text-[10px] text-muted-foreground">
                                            Visual condition pre-check from listing photos only — always inspect photos before buying.
                                        </p>
                                    </div>
                                )}

                                    {/* Auction Interface if Reverse Bidding */}
                                    {product.isReverseBidding && (
                                        <div className="mt-4">
                                            <BiddingInterface
                                                product={product}
                                                user={user}
                                                onAcceptBid={handleAcceptBid}
                                            />
                                        </div>
                                    )}

                                </div>

                                <p className="pt-3 text-center lg:text-right lg:order-last">
                                    <Link
                                        href={`/report-infringement?url=${encodeURIComponent(`/product/${product.id}`)}`}
                                        className="text-[11px] text-muted-foreground underline"
                                        data-testid="report-listing-link"
                                    >
                                        Report this listing
                                    </Link>
                                </p>
                            </div>



                            </div>
                        </div>
                    </div>

                </div>

            {/* Seller Multibuy Mix & Match Section */}
            {product.multibuyEnabled && sellerMultibuyProducts.length > 0 && (
                <section className="max-w-7xl mx-auto px-4 mt-12 mb-8 animate-in fade-in duration-300">
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4 mb-6">
                        <div>
                            <h2 className="text-xl md:text-2xl font-black uppercase tracking-tighter text-slate-900 dark:text-white flex items-center gap-2">
                                <Tag className="h-5 w-5 text-orange-700 fill-orange-500/10" />
                                Mix & Match Multibuy Deals
                            </h2>
                            <p className="text-xs font-semibold text-slate-500 mt-1">
                                Add more items from <b>{sellerDisplayName}</b>'s eligible collection to save!
                            </p>
                        </div>
                        {product.multiCardTier && (
                            <span className={cn(
                                "text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border self-start sm:self-auto",
                                product.multiCardTier === 'bronze' ? 'bg-orange-500/10 text-orange-700 border-orange-500/20' :
                                product.multiCardTier === 'silver' ? 'bg-slate-500/10 text-muted-foreground border-slate-500/20' :
                                product.multiCardTier === 'gold' ? 'bg-yellow-500/10 text-yellow-700 border-yellow-500/20' :
                                'bg-orange-500/10 text-orange-700 border-orange-500/20'
                            )}>
                                Eligible Tier: {product.multiCardTier}
                            </span>
                        )}
                    </div>
                    {loadingSellerMultibuy ? (
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
                            {[...Array(4)].map((_, i) => (
                                <div key={i} className="aspect-square bg-slate-100 dark:bg-slate-900 rounded-2xl animate-pulse" />
                            ))}
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                            {sellerMultibuyProducts.map((item) => (
                                <div 
                                    key={item.id} 
                                    className="group relative bg-white dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800/80 rounded-2xl p-2.5 flex flex-col justify-between hover:shadow-md transition-all duration-300"
                                >
                                    <Link href={`/product/${item.id}`} className="block aspect-square relative rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-950">
                                        <Image
                                            src={item.imageUrls[0]}
                                            alt={item.title}
                                            fill
                                            sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 15vw"
                                            className="object-cover group-hover:scale-105 transition-transform duration-300"
                                            style={productCoverStyle(item, 0)}
                                        />
                                    </Link>
                                    <div className="mt-2.5 space-y-1 flex-1 flex flex-col justify-between">
                                        <div>
                                            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 line-clamp-1 group-hover:text-primary transition-colors leading-tight">
                                                {item.title}
                                            </h4>
                                            <p className="text-xs font-black text-orange-700 dark:text-orange-700 mt-0.5">
                                                ${formatPrice(item.price)}
                                            </p>
                                        </div>
                                        <Button
                                            size="sm"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                addItem(item, 1);
                                                toast({
                                                    title: "Added to Cart",
                                                    description: `${item.title} is ready for multibuy!`,
                                                });
                                            }}
                                            className="w-full h-8 text-[10px] font-bold tracking-wider uppercase bg-card text-foreground hover:bg-muted dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 rounded-xl mt-2.5"
                                        >
                                            + Add to Cart
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {/* More From This Seller */}
            {moreFromSeller.length > 0 && (
                <section className="max-w-7xl mx-auto px-4 mt-10 mb-6" data-testid="more-from-seller-section">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-5">
                        <div>
                            <h2 className="text-xl md:text-2xl font-black uppercase tracking-tight text-slate-900 dark:text-white">
                                More from {sellerDisplayName}
                            </h2>
                            <p className="text-xs font-medium text-slate-500">
                                Combine shipping or bundle items from the same seller
                            </p>
                        </div>
                        {/* Seller storefront pages list basketball listings only, so coin listings don't link there. */}
                        {!isCoinListing(product) && <Button variant="ghost" size="sm" asChild className="font-bold text-primary">
                            <Link href={`/seller/${product.sellerId}`}>
                                View Storefront <ChevronRight className="h-4 w-4 ml-1" />
                            </Link>
                        </Button>}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                        {moreFromSeller.map((item) => (
                            <ProductCard key={item.id} product={item} />
                        ))}
                    </div>
                </section>
            )}

            {/* Similar Cards / Items */}
            {initialRelatedProducts && initialRelatedProducts.length > 0 && (
                <RelatedProductsCarousel
                    products={initialRelatedProducts}
                    title={product.category === 'Collector Cards' ? 'Similar Cards' : 'Similar Listings'}
                />
            )}

            {/* Trust Bar */}
            <section className="bg-primary/5 py-12 border-y border-primary/10">
                <div className="max-w-7xl mx-auto px-4 grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-white dark:bg-gray-800 rounded-xl flex items-center justify-center text-primary shadow-sm">
                            <CheckCircle className="h-6 w-6" />
                        </div>
                        <div>
                            <h4 className="font-bold text-lg">Verified Sellers</h4>
                            <p className="text-sm text-gray-500">Identity-verified local sneakerheads you can trust.</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-white dark:bg-gray-800 rounded-xl flex items-center justify-center text-primary shadow-sm">
                            <UserGroupIcon />
                        </div>
                        <div>
                            <h4 className="font-bold text-lg">Community Driven</h4>
                            <p className="text-sm text-gray-500">The safest way to rotate your rotation in Australia.</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Guest Message Dialog */}
            {product && seller && (
                <GuestMessageDialog
                    isOpen={isGuestMessageOpen}
                    onClose={() => setIsGuestMessageOpen(false)}
                    sellerId={seller.id}
                    productId={product.id}
                    productTitle={product.title}
                />
            )}

            {product && <StickyProductFooter product={product} user={isUserLoading ? null : user as any} onBuyNow={handleBuyNow} />}
            {product && !user && (
                <GuestCheckoutDialog
                    open={isGuestCheckoutOpen}
                    onOpenChange={setIsGuestCheckoutOpen}
                    product={{ id: product.id || productId, title: product.title, price: product.price }}
                    signInHref={`/sign-in?redirect=${encodeURIComponent(getProductUrl(product))}`}
                    payIdReady={!!seller?.payIdReady}
                />
            )}
            {product && (
                <MultiDealSelectionModal
                    open={isMultiDealModalOpen}
                    onOpenChange={setIsMultiDealModalOpen}
                    product={product}
                    eligibleProducts={multiDealCandidates}
                    loading={loadingMultiDealCandidates}
                />
            )}
        </main>
    );
}

function UserGroupIcon() {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
    )
}
