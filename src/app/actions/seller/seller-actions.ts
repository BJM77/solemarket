'use server';
import { pickPublicSellerFields } from '@/lib/utils/public-seller';

import { firestoreDb } from "@/lib/firebase/admin";
import { UserProfile, Product } from "@/lib/types";
import { serializeFirestoreData } from "@/lib/utils/serialization";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { verifyIdToken } from "@/lib/firebase/auth-admin";
import { SUPER_ADMIN_UIDS } from "@/lib/constants";
import { logActivity } from "@/services/activity-logs";
import { rejectAllBidsForProduct } from "@/lib/server/marketplace-internal";
import { assertNewListingsAllowed } from '@/lib/super-seller/server';
import { scheduleListingIndexNow } from '@/lib/seo/indexnow';
import { listingPriceError } from '@/lib/listings/listing-price';

/**
 * Helper to get the authenticated user's ID from the session cookie.
 * @deprecated Use verifyIdToken with a client-supplied token for sensitive actions.
 */
export async function getUserIdFromSession(idToken?: string): Promise<string | null> {
    if (idToken) {
        try {
            const decoded = await verifyIdToken(idToken);
            if (decoded?.uid) return decoded.uid;
        } catch (e) {
            // fall through to cookie
        }
    }

    const cookieStore = await cookies();
    const session = cookieStore.get('session') || cookieStore.get('__session');

    if (session?.value) {
        try {
            const { authAdmin } = await import('@/lib/firebase/admin');
            const decodedSession = await authAdmin.verifySessionCookie(session.value, true);
            return decodedSession.uid || null;
        } catch (error) {
            try {
                // Fallback attempt with verifyIdToken in case session cookie contains raw ID token
                const decodedToken = await verifyIdToken(session.value);
                return decodedToken.uid || null;
            } catch (fallbackError) {
                return null;
            }
        }
    }
    return null;
}

/**
 * Checks if a user is authorized to modify a product.
 * Returns true if user is the seller or an admin.
 */
async function isAuthorized(decodedToken: any, productData: Product): Promise<boolean> {
    const userId = decodedToken.uid;
    const isOwner = productData.sellerId === userId;
    const isAdmin = decodedToken.role === 'admin' || 
                    decodedToken.role === 'superadmin' || 
                    decodedToken.admin === true ||
                    SUPER_ADMIN_UIDS.includes(userId);
    
    return isOwner || isAdmin;
}

export type SellerWithCategories = UserProfile & {
    categories: string[];
    productCount: number;
};

export async function getSellersAction(): Promise<SellerWithCategories[]> {
    try {
        const db = firestoreDb;

        // 1. Fetch users who are sellers
        // Note: This assumes you have 'role' set to 'seller' or 'business'
        // If not consistent, we might need multiple queries or filtered in memory if filtered by accountType
        const sellersSnapshot = await db.collection('users')
            .where('role', 'in', ['seller', 'business', 'admin', 'superadmin'])
            .limit(50) // reasonable limit for now
            .get();

        // Also try filtering by accountType if role isn't universally used yet
        // const accountTypeSnapshot = await db.collection('users').where('accountType', '==', 'seller').get();

        // Deduplicate if we did multiple queries (skipping for now, trusting role)

        const sellers: SellerWithCategories[] = [];

        // 2. For each seller, fetch their categories
        // Use Promise.all for concurrency
        await Promise.all(sellersSnapshot.docs.map(async (doc: any) => {
            const userData = doc.data() as UserProfile;

            if (!doc.id) return;

            // Basic check to ensure they actually look like a seller (have a store name or are verified)
            // or just list them all. User request implies "list of sellers".

            // Fetch a few products to check categories
            const productsSnapshot = await db.collection('products')
                .where('sellerId', '==', doc.id)
                .where('status', '==', 'available')
                .orderBy('createdAt', 'desc')
                .limit(20)
                .get();

            if (productsSnapshot.empty) {
                // If no products, maybe don't show them? Or show with "No items"
                // User asked "show... categories available", implying only active sellers.
                return;
            }

            const products = productsSnapshot.docs.map((p: any) => p.data() as Product);
            const categorySet = new Set<string>();
            products.forEach((p: Product) => {
                if (p.category) categorySet.add(p.category);
            });

            sellers.push({
                ...(serializeFirestoreData(pickPublicSellerFields(userData as any)) as UserProfile),
                id: doc.id,
                categories: Array.from(categorySet),
                productCount: productsSnapshot.size // This is just the limit size, ideally count()
            });
        }));

        return sellers;
    } catch (error) {
        console.error("Error fetching sellers:", error);
        return [];
    }
}

export async function markAsSold(idToken: string, productId: string, fulfillmentType: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const userId = decodedToken.uid;

        const productRef = firestoreDb.collection('products').doc(productId);
        const productSnap = await productRef.get();
        if (!productSnap.exists) return { success: false, error: 'Product not found' };

        const productData = productSnap.data() as Product;
        if (!(await isAuthorized(decodedToken, productData))) {
            return { success: false, error: 'You do not have permission to modify this listing.' };
        }

        await productRef.update({
            status: 'sold',
            fulfillmentStatus: fulfillmentType,
            soldAt: new Date(),
        });

        scheduleListingIndexNow({ ...productData, id: productId });

        // Trigger review nudge if someone was holding/enquiring
        if (productData.heldBy) {
            const { triggerReviewNudge } = await import('@/lib/server/marketplace-internal');
            await triggerReviewNudge(productId, productData.heldBy);
        }
        revalidatePath('/sell/dashboard');
        return { success: true };
    } catch (error) {
        console.error('Error marking product as sold:', error);
        return { success: false, error: 'Failed to mark as sold' };
    }
}

export async function deleteListing(idToken: string, productId: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const userId = decodedToken.uid;

        const productRef = firestoreDb.collection('products').doc(productId);
        const productSnap = await productRef.get();
        if (!productSnap.exists) return { success: false, error: 'Product not found' };

        const productData = productSnap.data() as Product;
        if (!(await isAuthorized(decodedToken, productData))) {
            return { success: false, error: 'You do not have permission to delete this listing.' };
        }

        await productRef.update({
            status: 'deleted',
            deletedAt: new Date(),
            updatedAt: new Date(),
        });

        scheduleListingIndexNow({ ...productData, id: productId });

        // Notify Bidders that the item is no longer available
        await rejectAllBidsForProduct(productId, 'Seller removed listing');

        // Enterprise Safety: Log the deletion activity
        await logActivity({
            action: 'product_deleted',
            resourceId: productId,
            resourceType: 'product',
            performedBy: {
                uid: userId,
                email: decodedToken.email,
                displayName: decodedToken.name,
                role: decodedToken.role || 'seller'
            },
            details: {
                productTitle: productData.title,
                originalStatus: productData.status
            }
        });

        revalidatePath('/sell/dashboard');
        return { success: true };
    } catch (error) {
        console.error('Error deleting product:', error);
        return { success: false, error: 'Failed to delete listing' };
    }
}

export async function updateListing(idToken: string, productId: string, data: any) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const userId = decodedToken.uid;

        const productRef = firestoreDb.collection('products').doc(productId);
        const productSnap = await productRef.get();
        if (!productSnap.exists) return { success: false, error: 'Product not found' };

        const productData = productSnap.data() as Product;
        if (!(await isAuthorized(decodedToken, productData))) {
            return { success: false, error: 'You do not have permission to update this listing.' };
        }

        // A live listing can't be repriced to $0 (drafts and reverse-bid listings can).
        const nextStatus = data.status ?? productData.status;
        const nextIsDraft = data.isDraft ?? (productData as any).isDraft;
        if (data.price !== undefined && nextStatus === 'available' && nextIsDraft !== true) {
            const priceError = listingPriceError(data.price, { isReverseBidding: (data.isReverseBidding ?? productData.isReverseBidding) === true });
            if (priceError) return { success: false, error: priceError };
        }

        const isPriceDropped = data.price !== undefined && Number(data.price) < Number(productData.price);

        const ALLOWED_SELLER_UPDATE_KEYS = new Set([
            'title', 'title_lowercase', 'description', 'price', 'condition', 'category', 'subCategory',
            'brand', 'model', 'manufacturer', 'year', 'size', 'sizeUs', 'colorway', 'styleCode',
            'player', 'team', 'set', 'setName', 'cardNumber', 'parallel', 'rarity', 'sport',
            'isGraded', 'gradingCompany', 'grade', 'certNumber', 'isAutographed', 'isNumbered',
            'numberedOutOf', 'isRookie', 'imageUrls', 'imageFocalPoints', 'status', 'isDraft',
            'quantity', 'shippingMethod', 'shippingPrice', 'localPickup', 'location',
            'acceptsOffers', 'isNegotiable', 'floorPrice', 'autoAcceptPrice', 'isReverseBidding', 'startingBid', 'reservePrice', 'buyNowPrice',
            'keywords', 'tags', 'specs', 'notes',
            'centering', 'enquiryStatus', 'isSold', 'soldAt',
        ]);

        const isAdminCaller = decodedToken.role === 'admin' ||
            decodedToken.role === 'superadmin' ||
            decodedToken.admin === true ||
            SUPER_ADMIN_UIDS.includes(userId);

        const BLOCKED_PRIVATE_KEYS = new Set([
            'phoneNumber', 'phone', 'mobile', 'sellerPhone', 'contactPhone', 'email', 'sellerEmail',
            'contactEmail', 'payId', 'payID', 'payIdName', 'streetAddress', 'postcode', 'abn',
            'bankAccount', 'bsb', 'quickActionToken', 'sellerId',
        ]);

        const safeData: Record<string, any> = {};
        if (data && typeof data === 'object') {
            for (const [key, value] of Object.entries(data)) {
                if (BLOCKED_PRIVATE_KEYS.has(key)) continue;
                if (ALLOWED_SELLER_UPDATE_KEYS.has(key) || (isAdminCaller && !key.startsWith('__'))) {
                    safeData[key] = value;
                }
            }
        }

        const updatePayload: any = {
            ...safeData,
            updatedAt: new Date(),
        };

        if (isPriceDropped) {
            updatePayload.oldPrice = productData.price;
        }

        if ('imageFocalPoints' in data || 'imageUrls' in data) {
            const { sanitizeImageFocalPoints, remapFocalPointsByUrl } = await import('@/lib/images/focal-point');
            const urls = Array.isArray(updatePayload.imageUrls) ? updatePayload.imageUrls : (productData.imageUrls || []);
            // A client-sent array is positional to the new photo list. Without one, carry the
            // existing pins across by photo URL so removing/reordering never shifts them.
            const incoming = Array.isArray(data.imageFocalPoints)
                ? data.imageFocalPoints
                : remapFocalPointsByUrl(productData.imageUrls, productData.imageFocalPoints, urls);
            const focals = sanitizeImageFocalPoints(incoming, urls.length);
            if (focals) updatePayload.imageFocalPoints = focals;
            else if (productData.imageFocalPoints !== undefined) {
                const { FieldValue } = await import('firebase-admin/firestore');
                updatePayload.imageFocalPoints = FieldValue.delete();
            } else delete updatePayload.imageFocalPoints;
        }

        await productRef.update(updatePayload);

        if (data.price !== undefined || data.status !== undefined) {
            scheduleListingIndexNow({ ...productData, ...data, id: productId });
        }

        // Dispatch Price Drop Wishlist alerts in background if price is lowered
        if (isPriceDropped) {
            // Watched listings (want lists) are alerted by the alerts worker (target prices, baselines, push).
            try {
                const { kickSavedSearchAlerts } = await import('@/lib/jobs/saved-search-alerts');
                await kickSavedSearchAlerts();
            } catch { /* the scheduled run picks it up */ }
            try {
                const [favoritesSnap, watchersSnap] = await Promise.all([
                    firestoreDb.collectionGroup('favorites').where('productId', '==', productId).get(),
                    firestoreDb.collection('listing_watches').where('productId', '==', productId).get(),
                ]);
                // Someone who both favourited and watches gets the watch alert only.
                const watchers = new Set(watchersSnap.docs.map((d: any) => d.data()?.userId));

                if (!favoritesSnap.empty) {
                    const batch = firestoreDb.batch();
                    let batchCount = 0;

                    for (const favDoc of favoritesSnap.docs) {
                        const favUserRef = favDoc.ref.parent.parent;
                        const favUserId = favUserRef?.id;

                        if (favUserId && favUserId !== productData.sellerId && !watchers.has(favUserId)) {
                            const notificationRef = firestoreDb.collection('notifications').doc();
                            batch.set(notificationRef, {
                                recipientId: favUserId,
                                type: 'wishlist_alert',
                                title: '🔥 Price Drop Alert!',
                                message: `Good news! "${productData.title}" has dropped from $${productData.price} to $${data.price}!`,
                                link: `/product/${productId}`,
                                read: false,
                                createdAt: new Date()
                            });
                            batchCount++;
                            if (batchCount >= 450) {
                                await batch.commit();
                                batchCount = 0;
                            }
                        }
                    }
                    if (batchCount > 0) {
                        await batch.commit();
                    }
                }
            } catch (err) {
                console.error("Failed to send price drop notifications:", err);
            }
        }

        // Enterprise Safety: Log the update activity
        await logActivity({
            action: 'product_updated',
            resourceId: productId,
            resourceType: 'product',
            performedBy: {
                uid: userId,
                email: decodedToken.email,
                displayName: decodedToken.name,
                role: decodedToken.role || 'seller'
            },
            details: {
                productTitle: productData.title,
                changedFields: Object.keys(data)
            }
        });

        revalidatePath('/sell/dashboard');
        revalidatePath(`/product/${productId}`);
        return { success: true };
    } catch (error) {
        console.error('Error updating product:', error);
        return { success: false, error: 'Failed to update listing' };
    }
}

export async function republishListing(idToken: string, productId: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const userId = decodedToken.uid;

        const productRef = firestoreDb.collection('products').doc(productId);
        const productSnap = await productRef.get();
        if (!productSnap.exists) return { success: false, error: 'Product not found' };

        const productData = productSnap.data() as Product;
        if (!(await isAuthorized(decodedToken, productData))) {
            return { success: false, error: 'You do not have permission to republish this listing.' };
        }
        const republishPriceError = listingPriceError(productData.price, { isReverseBidding: productData.isReverseBidding === true });
        if (republishPriceError) return { success: false, error: republishPriceError };

        try {
            await assertNewListingsAllowed(userId, (decodedToken as any).role);
        } catch (e: any) {
            return { success: false, error: e?.message || 'New listings are paused.' };
        }

        await productRef.update({
            status: 'available', // Or 'active' depending on your schema. Using 'available' based on previous context.
            updatedAt: new Date(),
            soldAt: null, // Clear the sold date
            fulfillmentStatus: null, // Clear fulfillment status
            quantity: 1 // Ensure stock is reset when republishing
        });

        scheduleListingIndexNow({ ...productData, id: productId });
        revalidatePath('/sell/dashboard');
        revalidatePath(`/product/${productId}`);
        return { success: true };
    } catch (error) {
        console.error('Error republishing product:', error);
        return { success: false, error: 'Failed to republish listing' };
    }
}

