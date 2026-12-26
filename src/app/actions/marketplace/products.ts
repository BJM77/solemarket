'use server';

import { resolveSellerName } from '@/lib/utils/seller-name';
import * as admin from 'firebase-admin';
import { firestoreDb } from '@/lib/firebase/admin';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import { createUserProfile } from '@/lib/firebase/client-ops';
import type { Product, UserProfile } from '@/lib/types';
import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';

import { productFormSchema } from '@/schemas/product';
import { serializeFirestoreData } from "@/lib/utils/serialization";
import { normalizeCategory, RELATED_CATEGORIES } from '@/lib/constants/marketplace';
import { isPokemonListing, withoutPokemon } from "@/lib/pokemon-listings";
import { isCoinListing, withoutCoins } from "@/lib/coin-listings";

/** Main-site rails leave out TCG listings (own /pokemon section) and coins (not on benched.au). */
const mainSiteOnly = <T extends Product>(items: T[]): T[] => withoutCoins(withoutPokemon(items));
import { determineProductStorefrontId } from "@/config/storefronts";
import { assertNewListingsAllowed } from '@/lib/super-seller/server';
import { scheduleListingIndexNow } from '@/lib/seo/indexnow';

export type CreateProductResult =
    | { success: true; productId: string; }
    | { success: false; error: string; };

export async function createProductAction(
    idToken: string,
    productData: Partial<Product>
): Promise<CreateProductResult> {
    console.log('=== CREATE PRODUCT ACTION START ===');
    console.log('productData received keys:', Object.keys(productData));

    try {
        const decodedToken = await verifyIdToken(idToken);
        console.log('Token verified for UID:', decodedToken.uid);

        // 1. Rate Limiting: 20 products per hour per user
        const { rateLimit } = await import('@/lib/rate-limiter');
        const limitResult = await rateLimit(decodedToken.uid, 'create-product', 20, 3600);
        if (!limitResult.success) {
            return { success: false, error: 'Too many listings created recently. Please wait before adding more.' };
        }

        // 2. Image Domain Validation
        const allowedDomains = ['firebasestorage.googleapis.com', 'images.unsplash.com', 'storage.googleapis.com'];
        if (productData.imageUrls) {
            for (const url of productData.imageUrls) {
                try {
                    const urlObj = new URL(url);
                    if (!allowedDomains.some(domain => urlObj.hostname.includes(domain))) {
                        return { success: false, error: `Invalid image source: ${urlObj.hostname}` };
                    }
                } catch {
                    return { success: false, error: 'Invalid image URL provided.' };
                }
            }
        }

        const userRef = firestoreDb.collection('users').doc(decodedToken.uid);
        const userSnap = await userRef.get();

        const { SUPER_ADMIN_UIDS } = await import('@/lib/constants');
        const isSuperAdmin = SUPER_ADMIN_UIDS.includes(decodedToken.uid);

        let userRole = 'viewer';
        let canSell = false;
        let sellerName = 'User';
        let sellerAvatar = '';
        let sellerVerified = false;

        if (userSnap.exists) {
            const userProfile = userSnap.data() as UserProfile;
            userRole = userProfile.role || 'viewer';
            canSell = userProfile.canSell === true;
            sellerName = resolveSellerName(userProfile, decodedToken.name);
            sellerAvatar = userProfile.photoURL || '';
            sellerVerified = userProfile.isVerified || false;

            if (isSuperAdmin) {
                userRole = 'superadmin';
                canSell = true;
            }
        } else if (isSuperAdmin) {
            userRole = 'superadmin';
            canSell = true;
            sellerName = decodedToken.name || 'Super Admin';
            sellerAvatar = decodedToken.picture || '';
            sellerVerified = true;
        } else {
            console.error('User profile not found');
            await createUserProfile(decodedToken.uid, {
                email: decodedToken.email,
                displayName: decodedToken.name || 'User',
                role: isSuperAdmin ? 'superadmin' : 'seller',
                canSell: true,
            });
            userRole = isSuperAdmin ? 'superadmin' : 'seller';
            canSell = true;
            sellerName = decodedToken.name || 'User';
            sellerAvatar = decodedToken.picture || '';
            sellerVerified = true;
        }

        if (userRole !== 'superadmin' && userRole !== 'admin' && !canSell) {
            return { success: false, error: 'You do not have permission to list products.' };
        }

        if (userRole !== 'superadmin' && userRole !== 'admin') {
            try {
                await assertNewListingsAllowed(decodedToken.uid, userRole);
            } catch (e: any) {
                return { success: false, error: e?.message || 'New listings are paused.' };
            }
        }

        if (userRole === 'seller') {
            const userProductsSnap = await firestoreDb.collection('products')
                .where('sellerId', '==', decodedToken.uid)
                .where('status', 'in', ['available', 'pending_approval'])
                .count()
                .get();

            if (userProductsSnap.data().count >= 20) {
                return { success: false, error: 'Personal sellers are limited to 20 active items. Upgrade to Business to list more.' };
            }
        }

        const productsCollection = firestoreDb.collection("products");
        const docRef = productsCollection.doc();

        const validationResult = productFormSchema.safeParse(productData);
        if (!validationResult.success) {
            const errorMessages = validationResult.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ');
            return { success: false, error: `Validation Failed: ${errorMessages}` };
        }

        const validData = validationResult.data;
        if (!(validData as any).isReverseBidding && !(Number(validData.price) > 0)) {
            return { success: false, error: 'Price must be more than $0.' };
        }

        const finalData: Product = {
            ...validData,
            description: validData.description || '',
            id: docRef.id,
            sellerId: decodedToken.uid,
            sellerName: sellerName,
            sellerAvatar: sellerAvatar,
            sellerVerified: sellerVerified,
            sellerIsSuperSeller: Boolean((userSnap.exists && (userSnap.data() as any)?.abn && String((userSnap.data() as any).abn).replace(/\D/g, '').length === 11)),
            status: (userRole === 'admin' || userRole === 'superadmin') ? 'available' : 'pending_approval',
            createdAt: admin.firestore.FieldValue.serverTimestamp() as any,
            updatedAt: admin.firestore.FieldValue.serverTimestamp() as any,
            storefrontId: (validData as any).storefrontId || determineProductStorefrontId(validData),
            isFeatured: false,
            isPromoted: false,
            views: 0,
            uniqueViews: 0,
        };

        if (validData.imageUrls && validData.imageUrls.length > 0) {
            try {
                console.log('Running AI Intelligence Pipeline for product:', validData.title);
                const { analyzeProductImage } = await import('../system/ai-images');
                const analysisPromises = validData.imageUrls.map(url =>
                    analyzeProductImage(url, validData.title)
                );
                const analysisResults = await Promise.all(analysisPromises);

                finalData.aiIntelligence = analysisResults;
                finalData.imageAltTexts = analysisResults.map(r => r.altText);
                finalData.qualityScore = Math.min(...analysisResults.map(r => r.qualityScore));
                finalData.isSafe = analysisResults.every(r => r.isSafe);

                if (!finalData.isSafe) {
                    finalData.safetyReason = analysisResults.find(r => !r.isSafe)?.safetyReason;
                    finalData.status = 'on_hold';
                }

                const firstResult = analysisResults[0];
                if (firstResult.detectedAttributes) {
                    if (!finalData.year && firstResult.detectedAttributes.year) {
                        finalData.year = firstResult.detectedAttributes.year;
                    }
                    if (!finalData.manufacturer && firstResult.detectedAttributes.brand) {
                        finalData.manufacturer = firstResult.detectedAttributes.brand;
                    }
                }
            } catch (error) {
                console.warn('AI Pipeline failed:', error);
                finalData.imageAltTexts = validData.imageUrls.map(() => validData.title);
            }
        }

        const { sanitizeImageFocalPoints } = await import('@/lib/images/focal-point');
        const focals = sanitizeImageFocalPoints(
            (validData as any).imageFocalPoints ?? (productData as any).imageFocalPoints,
            (validData.imageUrls || []).length,
        );
        if (focals) (finalData as any).imageFocalPoints = focals;

        (finalData as any).title_lowercase = validData.title.toLowerCase();
        const keywords = generateKeywords(validData.title);
        if (validData.brand) keywords.push(...generateKeywords(validData.brand));
        if (validData.subCategory) keywords.push(...generateKeywords(validData.subCategory));
        if (validData.category) keywords.push(...generateKeywords(validData.category));
        if (validData.description) keywords.push(...generateKeywords(validData.description));
        (finalData as any).keywords = [...new Set(keywords)];

        // Clean undefined values from finalData to avoid Firestore document errors
        const cleanedData = Object.fromEntries(
            Object.entries(finalData).filter(([_, value]) => value !== undefined)
        );
        await docRef.set(cleanedData);
        console.log('Product saved:', docRef.id);

        revalidatePath('/browse');
        revalidateTag('products');
        revalidatePath(`/product/${docRef.id}`);
        revalidateTag('active-listings-count');
        revalidateTag('products-featured');
        revalidateTag('products-sneakers');

        // Keep the external search index in sync (no-op when SEARCH_PROVIDER is unset; never throws).
        void import('@/lib/search').then(({ syncProductToIndex }) => syncProductToIndex(docRef.id, finalData as any));

        return { success: true, productId: docRef.id };

    } catch (error: any) {
        console.error("Error in createProductAction:", error);
        return { success: false, error: error.message || 'An unexpected error occurred.' };
    }
}

export async function createBulkProductsAction(
    idToken: string,
    productsData: Partial<Product>[]
): Promise<{ success: true; count: number } | { success: false; error: string }> {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const productsCollection = firestoreDb.collection("products");
        const batch = firestoreDb.batch();

        for (const data of productsData) {
            const docRef = productsCollection.doc();
            const finalData = {
                ...data,
                id: docRef.id,
                sellerId: decodedToken.uid,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                storefrontId: (data as any).storefrontId || determineProductStorefrontId(data),
                status: 'available',
                views: 0,
                uniqueViews: 0,
            };
            batch.set(docRef, finalData);
        }

        await batch.commit();
        revalidatePath('/browse');
        revalidateTag('products');
        revalidateTag('active-listings-count');
        revalidateTag('products-featured');
        revalidateTag('products-sneakers');

        return { success: true, count: productsData.length };
    } catch (error: any) {
        console.error("Bulk Create Error:", error);
        return { success: false, error: error.message };
    }
}

export async function recordProductView(productId: string, viewerId?: string) {
    const productRef = firestoreDb.collection('products').doc(productId);
    const safeViewerId = viewerId
        ? String(viewerId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
        : '';

    return firestoreDb.runTransaction(async (transaction: any) => {
        const productDoc = await transaction.get(productRef);

        if (!productDoc.exists) {
            return;
        }

        const productData = productDoc.data() || {};
        // Never count seller self-views
        if (safeViewerId && productData.sellerId && safeViewerId === productData.sellerId) {
            return;
        }

        const nowMs = Date.now();
        const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per viewer

        if (safeViewerId) {
            const viewRef = productRef.collection('views').doc(safeViewerId);
            const viewDoc = await transaction.get(viewRef);

            if (viewDoc.exists) {
                const prevTs = viewDoc.data()?.timestamp;
                const prevMs =
                    prevTs && typeof prevTs.toMillis === 'function'
                        ? prevTs.toMillis()
                        : prevTs?._seconds
                            ? prevTs._seconds * 1000
                            : 0;
                // Deduplicate rapid refreshes / back-forward revisits within 30 minutes
                if (prevMs && nowMs - prevMs < COOLDOWN_MS) {
                    return;
                }
                transaction.update(viewRef, {
                    timestamp: admin.firestore.FieldValue.serverTimestamp(),
                });
            } else {
                transaction.set(viewRef, {
                    timestamp: admin.firestore.FieldValue.serverTimestamp(),
                    viewerId: safeViewerId,
                    isGuest: safeViewerId.startsWith('anon_'),
                });
            }

            const updates: any = {
                views: admin.firestore.FieldValue.increment(1),
                lastViewedTimestamp: admin.firestore.FieldValue.serverTimestamp(),
            };
            if (!viewDoc.exists) {
                updates.uniqueViews = admin.firestore.FieldValue.increment(1);
            }
            transaction.update(productRef, updates);
            return;
        }

        transaction.update(productRef, {
            views: admin.firestore.FieldValue.increment(1),
            lastViewedTimestamp: admin.firestore.FieldValue.serverTimestamp(),
        });
    });
}

export async function getRecentViewCount(productId: string, hours: number = 24) {
    try {
        const threshold = new Date(Date.now() - hours * 60 * 60 * 1000);

        const viewsSnap = await firestoreDb
            .collection('products')
            .doc(productId)
            .collection('views')
            .where('timestamp', '>=', threshold)
            .count()
            .get();

        return viewsSnap.data().count;
    } catch (error) {
        console.error('Error fetching recent view count:', error);
        return 0;
    }
}

export async function getAdjacentProducts(currentId: string, createdAt: any) {
    try {
        const productsRef = firestoreDb.collection('products');
        let timestamp;
        if (createdAt && typeof createdAt.toDate === 'function') {
            timestamp = createdAt;
        } else if (createdAt && createdAt.seconds) {
            timestamp = admin.firestore.Timestamp.fromMillis(createdAt.seconds * 1000);
        } else if (createdAt && createdAt.value) {
            timestamp = admin.firestore.Timestamp.fromDate(new Date(createdAt.value));
        } else if (createdAt instanceof Date) {
            timestamp = admin.firestore.Timestamp.fromDate(createdAt);
        } else if (typeof createdAt === 'string' || typeof createdAt === 'number') {
            timestamp = admin.firestore.Timestamp.fromDate(new Date(createdAt));
        } else {
            return { prevId: null, nextId: null };
        }

        // Stay within the same section: TCG listings step to TCG, everything else skips them.
        const currentSnap = await productsRef.doc(currentId).get();
        const currentIsPokemon = isPokemonListing(currentSnap.data() as any);
        const currentIsCoin = isCoinListing(currentSnap.data() as any);

        const prevSnap = await productsRef
            .where('createdAt', '>', timestamp)
            .orderBy('createdAt', 'asc')
            .limit(15)
            .get();

        const nextSnap = await productsRef
            .where('createdAt', '<', timestamp)
            .orderBy('createdAt', 'desc')
            .limit(15)
            .get();

        const findFirstAvailable = (docs: admin.firestore.QueryDocumentSnapshot[]) => {
            const match = docs.find(doc => doc.data().status === 'available' && isPokemonListing(doc.data() as any) === currentIsPokemon && isCoinListing(doc.data() as any) === currentIsCoin);
            return match ? match.id : null;
        };

        return {
            prevId: findFirstAvailable(prevSnap.docs),
            nextId: findFirstAvailable(nextSnap.docs)
        };
    } catch (error) {
        console.error("Error fetching adjacent products:", error);
        return { prevId: null, nextId: null };
    }
}

export const getFeaturedProducts = unstable_cache(
    async (limitCount: number = 8): Promise<Product[]> => {
        const { firestoreDb } = await import('@/lib/firebase/admin');
        try {
            // Newest available listings first. There used to be a 60-day createdAt
            // cutoff here; once no listing was newer than 60 days the home page's
            // "Popular Listings" (formerly Ending Soon) rail rendered empty (products: []) even with 76 live
            // listings. Ordering + limit already favours fresh stock.
            try {
                const snapshot = await firestoreDb.collection('products')
                    .where('status', '==', 'available')
                    .orderBy('createdAt', 'desc')
                    .limit(Math.max(limitCount * 4, 48))
                    .get();

                if (!snapshot.empty) {
                    // "Popular Listings": rank a recent pool by view count (newest wins ties).
                    const pool = mainSiteOnly(snapshot.docs.map((doc: any) => serializeFirestoreData({
                        id: doc.id,
                        ...doc.data(),
                    })) as Product[]);
                    return pool
                        .map((p, i) => ({ p, i, v: Number((p as any).views) || 0 }))
                        .sort((a, b) => b.v - a.v || a.i - b.i)
                        .slice(0, limitCount)
                        .map(x => x.p);
                }
            } catch (indexError: any) {
                console.warn("Featured products optimal query failed, falling back.");
            }

            const fallbackSnapshot = await firestoreDb.collection('products')
                .where('status', '==', 'available')
                .limit(limitCount)
                .get();

            return mainSiteOnly(fallbackSnapshot.docs.map((doc: any) => serializeFirestoreData({
                id: doc.id,
                ...doc.data(),
            })) as Product[]);
        } catch (error) {
            console.error("Error fetching featured products:", error);
            return [];
        }
    },
    ['products-featured'],
    { revalidate: 1, tags: ['products-featured'] }
);

/**
 * Most-viewed live listings across the whole catalogue (not just a recent pool), for
 * the homepage "Popular Listings" rail. Uses the existing (status, views desc,
 * createdAt desc) index; listings without a views count are left out here and the
 * rail backfills from the newest listings. Returns [] if the query fails.
 */
export const getMostViewedProducts = unstable_cache(
    async (limitCount: number = 40): Promise<Product[]> => {
        try {
            const { firestoreDb } = await import('@/lib/firebase/admin');
            const snapshot = await firestoreDb.collection('products')
                .where('status', '==', 'available')
                .orderBy('views', 'desc')
                .orderBy('createdAt', 'desc')
                .limit(Math.max(limitCount, 15))
                .get();
            return mainSiteOnly(snapshot.docs.map((doc: any) => serializeFirestoreData({
                id: doc.id,
                ...doc.data(),
            })) as Product[]).slice(0, limitCount);
        } catch (error) {
            console.warn('Most-viewed products query failed; Popular Listings uses the recent pool.', error);
            return [];
        }
    },
    ['products-most-viewed'],
    { revalidate: 60, tags: ['products-featured'] }
);

function generateKeywords(text: string): string[] {
    if (!text) return [];
    const words = text.toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(word => word.length >= 2);
    const keywords: string[] = [];
    words.forEach(word => keywords.push(word));
    if (text.length < 50) keywords.push(text.toLowerCase().trim());
    return [...new Set(keywords)];
}

const ACTIVE_CATEGORIES = [
    'Sneakers', 'Shoes', 'shoes', 'sneakers',
    'Collector Cards', 'Trading Cards', 'Cards', 'collector-cards', 'trading-cards',
    'Accessories', 'Apparel'
];

export const getActiveProducts = unstable_cache(
    async (limitCount: number = 20): Promise<Product[]> => {
        try {
            // No 60-day cutoff (see getFeaturedProducts): it emptied the home
            // page's "Just Listed" rail once every listing was older than that.
            try {
                const snapshot = await firestoreDb.collection('products')
                    .where('category', 'in', ACTIVE_CATEGORIES)
                    .where('status', '==', 'available')
                    .orderBy('createdAt', 'desc')
                    .limit(Math.max(limitCount * 4, 48))
                    .get();

                if (!snapshot.empty) {
                    // Newest first. Coins and TCG are filtered out for the main-site rails.
                    const pool = mainSiteOnly(snapshot.docs.map((doc: any) => serializeFirestoreData({
                        id: doc.id,
                        ...doc.data(),
                    })) as Product[]);
                    return pool.slice(0, limitCount);
                }
            } catch (indexError) {
                console.warn("Active products optimal query failed, falling back.");
            }
            {
                const fallbackSnapshot = await firestoreDb.collection('products')
                    .where('status', '==', 'available')
                    .orderBy('createdAt', 'desc')
                    .limit(Math.max(limitCount * 4, 48))
                    .get();
                return mainSiteOnly(fallbackSnapshot.docs.map((doc: any) => serializeFirestoreData({
                    id: doc.id,
                    ...doc.data(),
                })) as Product[]).slice(0, limitCount);
            }
        } catch (error) {
            console.error("Error fetching active products:", error);
            return [];
        }
    },
    ['products-sneakers'],
    { revalidate: 1, tags: ['products-sneakers'] }
);

export const getActiveListingCount = unstable_cache(
    async (): Promise<number> => {
        try {
            // Live count of every available listing, including Pokémon/TCG and coins.
            const snapshot = await firestoreDb.collection('products')
                .where('status', '==', 'available')
                .get();
            return snapshot.size;
        } catch (error: any) {
            console.error(`[getActiveListingCount] Error: ${error.message}`);
            return 0;
        }
    },
    ['active-listings-count'],
    { revalidate: 1, tags: ['active-listings-count'] }
);

export const getSimilarProductsByCategory = unstable_cache(
    async (currentId: string, category: string, limitCount: number = 8): Promise<Product[]> => {
        try {
            const normalized = normalizeCategory(category);
            const related = RELATED_CATEGORIES[normalized] || [category];

            const currentSnap = await firestoreDb.collection('products').doc(currentId).get();
            const currentData = currentSnap.exists ? ({ id: currentId, ...currentSnap.data() } as any) : null;
            const currentIsTcg = isPokemonListing(currentData as any);
            const currentIsCoin = isCoinListing(currentData as any);
            const sameSection = (p: Product) =>
                isPokemonListing(p) === currentIsTcg && isCoinListing(p) === currentIsCoin;

            const targetSize = String(currentData?.size || '').trim().toLowerCase();
            const targetModel = String(currentData?.model || '').trim().toLowerCase();
            const targetBrand = String(currentData?.brand || currentData?.manufacturer || '').trim().toLowerCase();

            const similarityScore = (p: Product): number => {
                let s = 0;
                const pModel = String(p.model || '').trim().toLowerCase();
                const pTitle = String(p.title || '').toLowerCase();
                const pSize = String(p.size || '').trim().toLowerCase();
                const pBrand = String(p.brand || p.manufacturer || '').trim().toLowerCase();
                if (targetModel && (pModel === targetModel || pTitle.includes(targetModel))) s += 4;
                if (targetSize && pSize === targetSize) s += 3;
                if (targetBrand && (pBrand === targetBrand || pTitle.includes(targetBrand))) s += 2;
                return s;
            };

            // Over-fetch: Collector Cards mixes sports and TCG, so we filter in memory.
            const poolSize = Math.max(limitCount * 6, 48);

            try {
                const snapshot = await firestoreDb.collection('products')
                    .where('category', 'in', related)
                    .where('status', '==', 'available')
                    .orderBy('createdAt', 'desc')
                    .limit(poolSize)
                    .get();

                const products = snapshot.docs.map((doc: any) => serializeFirestoreData({
                    id: doc.id,
                    ...doc.data(),
                })) as Product[];

                return products
                    .filter(p => p.id !== currentId && sameSection(p))
                    .sort((a, b) => similarityScore(b) - similarityScore(a))
                    .slice(0, limitCount);
            } catch (indexError) {
                const fallbackSnapshot = await firestoreDb.collection('products')
                    .where('category', 'in', related)
                    .where('status', '==', 'available')
                    .limit(poolSize)
                    .get();

                const products = fallbackSnapshot.docs.map((doc: any) => serializeFirestoreData({
                    id: doc.id,
                    ...doc.data(),
                })) as Product[];

                return products
                    .filter(p => p.id !== currentId && sameSection(p))
                    .sort((a, b) => similarityScore(b) - similarityScore(a))
                    .slice(0, limitCount);
            }
        } catch (error) {
            console.error("Error fetching similar products:", error);
            return [];
        }
    },
    ['similar-products-category'],
    { revalidate: 3600 }
);

export async function verifyExternalUrlStatus(url: string): Promise<{ isAvailable: boolean; reason?: string }> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
    });

    if (res.status === 404 || res.status === 410) {
      return { isAvailable: false, reason: `HTTP ${res.status} Page Not Found` };
    }

    const text = await res.text();
    const lowerText = text.toLowerCase();

    if (
      lowerText.includes('this listing is no longer available') ||
      lowerText.includes('content not found') ||
      lowerText.includes('this item has been sold') ||
      lowerText.includes("isn't available right now") ||
      lowerText.includes("this page isn't available")
    ) {
      return { isAvailable: false, reason: 'Facebook listing marked as removed or unavailable' };
    }

    return { isAvailable: true };
  } catch (err: any) {
    console.warn(`URL check failed for ${url}:`, err.message);
    return { isAvailable: true };
  }
}

export async function checkExternalUrlStatusAction(productId: string) {
  try {
    const docRef = firestoreDb.collection('products').doc(productId);
    const snap = await docRef.get();
    if (!snap.exists) return { success: false, error: 'Product not found' };

    const product = snap.data() as Product;
    if (!product.externalUrl) {
      return { success: false, error: 'Product has no external listing URL' };
    }

    const check = await verifyExternalUrlStatus(product.externalUrl);
    const now = admin.firestore.FieldValue.serverTimestamp();

    if (!check.isAvailable) {
      await docRef.update({
        status: 'sold',
        soldAt: now,
        lastExternalCheckAt: now,
        externalStatusReason: check.reason || 'Listing no longer available',
      });
      scheduleListingIndexNow({ ...product, id: productId });
      revalidatePath(`/product/${productId}`);
      revalidatePath('/sell/dashboard');
      revalidatePath('/seller/dashboard');
      return { success: true, status: 'sold', reason: check.reason };
    } else {
      await docRef.update({
        lastExternalCheckAt: now,
      });
      return { success: true, status: 'available' };
    }
  } catch (error: any) {
    console.error('Error checking external URL status:', error);
    return { success: false, error: error.message };
  }
}