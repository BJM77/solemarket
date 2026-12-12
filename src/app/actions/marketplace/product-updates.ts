'use server';

import { getSellerEmail } from '@/lib/server/seller-email';
import { firestoreDb } from '@/lib/firebase/admin';
import { ensureActionAuth } from '@/lib/action-utils';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { sendTelegramNotification } from '@/lib/telegram';
import { sendSellerEnquiryEmail } from '@/lib/email';
import { revalidateTag } from 'next/cache';
import { verifyActionCode } from '../auth/email-verification';
import { assertNewListingsAllowed } from '@/lib/super-seller/server';
import { scheduleListingIndexNow } from '@/lib/seo/indexnow';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import { issueQuickActionToken, quickActionUrl } from '@/lib/security/quick-action-server';


/** Nudge the want-list alerts worker (watched-listing price drops). Best effort, never throws. */
async function kickWantAlerts() {
    try {
        const { kickSavedSearchAlerts } = await import('@/lib/jobs/saved-search-alerts');
        await kickSavedSearchAlerts();
    } catch { /* the scheduled run picks it up */ }
}

export async function updateProductPrice(productId: string, newPrice: number, idToken: string) {
    if (!productId || typeof newPrice !== 'number' || !idToken) {
        return { success: false, error: 'Invalid input' };
    }

    try {
        await ensureActionAuth(idToken, ['admin', 'superadmin']);

        const docRef = firestoreDb.collection('products').doc(productId);
        const docSnap = await docRef.get();
        if (!docSnap.exists) return { success: false, error: 'Product not found' };

        const productData = docSnap.data();
        const oldPrice = productData?.price || 0;

        await docRef.update({
            price: newPrice,
            oldPrice: oldPrice, // Save for visual "Price Drop" badge
            updatedAt: FieldValue.serverTimestamp()
        });

        scheduleListingIndexNow({ ...productData, id: productId });

        // Detect Price Drop and Notify
        if (newPrice < oldPrice) {
            const dropAmount = oldPrice - newPrice;
            const dropPercent = Math.round((dropAmount / oldPrice) * 100);

            // 1. Notify Admin/Telegram
            await sendTelegramNotification(
                `<b>📉 Price Drop Alert!</b>\n\n` +
                `<b>Product:</b> ${productData?.title}\n` +
                `<b>Old Price:</b> $${oldPrice}\n` +
                `<b>New Price:</b> $${newPrice} (-${dropPercent}%)\n\n` +
                `<a href="https://benched.au/product/${productId}">View Product</a>`
            );

            // 2. Background: Find all users who favorited this and prepare notifications
            // (In a real app, this would queue a job to send Push/Email)
            const favoritesSnap = await firestoreDb.collectionGroup('favorites')
                .where('productId', '==', productId) // Assuming the favorite doc has the product ID
                .get();

            console.log(`Price drop: Notifying ${favoritesSnap.size} interested users.`);
            await kickWantAlerts();
        }

        revalidateTag('products-featured');
        revalidateTag('products-sneakers');

        return { success: true };
    } catch (error: any) {
        console.error('Update price error:', error);
        return { success: false, error: error.message };
    }
}

export async function bulkUpdateProductPrice(productIds: string[], newPrice: number, idToken: string) {
    if (!productIds.length || typeof newPrice !== 'number' || !idToken) {
        return { success: false, error: 'Invalid input' };
    }

    try {
        await ensureActionAuth(idToken, ['admin', 'superadmin']);

        const batch = firestoreDb.batch();
        productIds.forEach(id => {
            const ref = firestoreDb.collection('products').doc(id);
            batch.update(ref, {
                price: newPrice,
                updatedAt: FieldValue.serverTimestamp()
            });
        });

        await batch.commit();
        await kickWantAlerts();

        revalidateTag('products-featured');
        revalidateTag('products-sneakers');

        return { success: true };
    } catch (error: any) {
        console.error('Bulk update price error:', error);
        return { success: false, error: error.message };
    }
}

export async function internalHoldProduct(
    productId: string,
    userId: string,
    durationMinutes: number,
    reason: 'checkout' | 'negotiation' | 'enquiry'
) {
    const now = new Date();
    const docRef = firestoreDb.collection('products').doc(productId);
    const holdDocRef = docRef.collection('holds').doc(userId);

    return await firestoreDb.runTransaction(async (transaction: any) => {
        const docSnap = await transaction.get(docRef);
        if (!docSnap.exists) throw new Error('Product not found');
        const data = docSnap.data();

        const currentHoldExpiresAt = data.holdExpiresAt?.toDate();
        const isCurrentlyHeld = currentHoldExpiresAt && currentHoldExpiresAt > now;

        if (isCurrentlyHeld && data.heldBy !== userId) {
            throw new Error('This item is currently reserved by another buyer.');
        }

        const holdExpiresAt = new Date(now.getTime() + durationMinutes * 60 * 1000);
        const updateData: any = {
            heldBy: userId,
            holdExpiresAt: Timestamp.fromDate(holdExpiresAt),
            holdReason: reason,
            updatedAt: FieldValue.serverTimestamp()
        };

        transaction.update(docRef, updateData);

        const holdSnap = await transaction.get(holdDocRef);
        const currentCount = holdSnap.exists ? (holdSnap.data()?.holdCount || 0) : 0;

        transaction.set(holdDocRef, {
            userId: userId,
            productId: productId,
            expiresAt: Timestamp.fromDate(holdExpiresAt),
            reason: reason,
            holdCount: currentCount + 1,
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return { success: true, expiresAt: holdExpiresAt };
    });
}

export async function holdProductAction(
    productId: string,
    idToken: string,
    durationMinutes: number,
    reason: 'checkout' | 'negotiation' | 'enquiry'
) {
    if (!productId || !idToken) return { success: false, error: 'Invalid Input' };

    try {
        const { uid: userId } = await ensureActionAuth(idToken);
        return await internalHoldProduct(productId, userId, durationMinutes, reason);
    } catch (error: any) {
        console.error('Hold product error:', error);
        return { success: false, error: error.message };
    }
}

export async function recordProductEnquiry(
    productId: string, 
    buyerUid?: string,
    guestEmail?: string,
    verificationCode?: string,
    idToken?: string
) {
    if (!productId || (!buyerUid && !guestEmail)) return { success: false, error: 'Invalid Input' };

    let effectiveUid = buyerUid;

    try {
        if (!buyerUid && guestEmail && verificationCode) {
            // Verify guest email before proceeding
            const verifyResult = await verifyActionCode(guestEmail, verificationCode);
            if (!verifyResult.success) {
                return { success: false, error: verifyResult.error || "Verification failed" };
            }
            effectiveUid = `guest_${guestEmail.replace(/\./g, '_')}`;
        }

        if (!effectiveUid) {
            return { success: false, error: 'Authentication or Guest Verification required.' };
        }

        // A signed-in buyer must prove who they are (server actions accept any arguments).
        if (buyerUid) {
            if (!idToken) return { success: false, error: 'Authentication required.' };
            const decoded = await verifyIdToken(idToken).catch(() => null);
            if (!decoded || decoded.uid !== buyerUid) return { success: false, error: 'Authentication required.' };
        }

        const now = new Date();
        const docRef = firestoreDb.collection('products').doc(productId);
        const docSnap = await docRef.get();
        if (!docSnap.exists) return { success: false, error: 'Product not found' };
        
        const data = docSnap.data();

        // 1. Check if user already has 2 active holds elsewhere (using collectionGroup query on holds sub-collection)
        const activeHoldsSnap = await firestoreDb.collectionGroup('holds')
            .where('userId', '==', effectiveUid)
            .where('expiresAt', '>', Timestamp.fromDate(now))
            .get();
        
        if (activeHoldsSnap.size >= 2) {
            return { success: false, error: 'You can only have 2 active "Buy & Collect" holds at once.' };
        }

        // 2. Check how many times THIS user has held THIS item from the sub-collection doc
        const userHoldDocRef = docRef.collection('holds').doc(effectiveUid);
        const userHoldSnap = await userHoldDocRef.get();
        const userHoldCount = userHoldSnap.exists ? (userHoldSnap.data()?.holdCount || 0) : 0;

        if (userHoldCount >= 3) {
            return { success: false, error: 'You have reached the maximum number of holds (3) for this specific item.' };
        }

        if (!effectiveUid) return { success: false, error: 'Authorization error' };

        // 3. Apply the 5-minute hold using the shared logic
        const holdResult = await internalHoldProduct(productId, effectiveUid, 5, 'enquiry');
        if (!holdResult.success) return holdResult;

        await docRef.update({
            contactCallCount: FieldValue.increment(1),
            enquiryStatus: 'enquired',
            enquiryUpdatedAt: FieldValue.serverTimestamp()
        });

        // One-time, hashed, server-only quick-action tokens (never stored on the public product doc).
        const sellerToken = await issueQuickActionToken(productId, data?.sellerId, ['pending', 'available', 'sold'], 'seller-enquiry');
        const buyerToken = await issueQuickActionToken(productId, data?.sellerId, ['sold'], 'buyer-proof-of-sale');
        const pendingLink = quickActionUrl(sellerToken, 'pending');
        const relistLink = quickActionUrl(sellerToken, 'available');
        const proofOfSaleUrl = quickActionUrl(buyerToken, 'sold');

        // Notify via Telegram
        await sendTelegramNotification(
            `<b>🤝 New 'Buy & Collect' Enquiry!</b>\n\n` +
            `<b>Item:</b> ${data?.title}\n` +
            `<b>Seller:</b> ${data?.sellerName}\n` +
            `<b>Hold Expiry:</b> 5 Minutes\n\n` +
            `<a href="${pendingLink}">Mark as Pending</a> | <a href="${relistLink}">Relist</a>`
        );

        // Notify via Email (Professional Transactional Email)
        const sellerEmail = await getSellerEmail(data?.sellerId);
        if (sellerEmail) {
            await sendSellerEnquiryEmail({
                to: sellerEmail,
                sellerName: data.sellerName || 'Seller',
                productTitle: data.title,
                price: data.price.toString(),
                pendingLink,
                relistLink
            });
        }

        const holdExpiresAt = holdResult.expiresAt;
        // The seller's phone is released only to a buyer who now holds the item.
        let sellerPhone = '';
        try {
            const sellerSnap = data?.sellerId ? await firestoreDb.collection('users').doc(data.sellerId).get() : null;
            sellerPhone = (sellerSnap?.data()?.phoneNumber as string) || (data?.phoneNumber as string) || '';
        } catch { /* phone stays hidden */ }
        return { success: true, expiresAt: holdExpiresAt, sellerPhone, proofOfSaleUrl };
    } catch (error: any) {
        console.error('Record enquiry error:', error);
        return { success: false, error: error.message };
    }
}

export async function updateEnquiryStatus(productId: string, newStatus: 'pending' | 'sold' | 'available', idToken: string) {
    if (!productId || !idToken) return { success: false, error: 'Missing data' };

    try {
        const decoded = await ensureActionAuth(idToken);
        const docRef = firestoreDb.collection('products').doc(productId);
        const docSnap = await docRef.get();
        
        if (!docSnap.exists) return { success: false, error: 'Product not found' };
        
        const data = docSnap.data();
        // Ensure only the seller or admin can update status
        if (data?.sellerId !== decoded.uid && decoded.role !== 'admin' && decoded.role !== 'superadmin') {
            throw new Error('Forbidden: Unauthorized status update.');
        }

        let updateData: any = { 
            enquiryStatus: newStatus,
            updatedAt: FieldValue.serverTimestamp() 
        };

        if (newStatus === 'sold') {
            updateData.status = 'sold';
            // We soft-delete by setting status to sold, effectively removing it from the feed
        } else if (newStatus === 'available') {
            updateData.status = 'available';
            updateData.enquiryStatus = FieldValue.delete(); // Clear the flag
        } else if (newStatus === 'pending') {
            // Pending keeps status 'available' but enquiryStatus 'pending' blocks contact
        }

        await docRef.update(updateData);
        if (updateData.status) {
            scheduleListingIndexNow({ ...data, id: productId });
        }
        revalidateTag('products-featured');
        
        return { success: true };
    } catch (error: any) {
        console.error('Update enquiry status error:', error);
        return { success: false, error: error.message };
    }
}

export async function incrementProductContactCount(productId: string, idToken: string) {
    if (!productId || !idToken) {
        return { success: false, error: 'Invalid Input' };
    }

    try {
        // Require at least a valid user token to prevent guest scraping/spamming
        await ensureActionAuth(idToken);
        await firestoreDb.collection('products').doc(productId).update({
            contactCallCount: FieldValue.increment(1)
        });
        return { success: true };
    } catch (error: any) {
        console.error('Increment contact count error:', error);
        // We don't want to alert the user really, just log it.
        return { success: false, error: error.message };
    }
}

export async function deleteProductsAction(productIds: string[], idToken: string) {
    if (!productIds.length || !idToken) return { success: false, error: 'Missing data' };
    try {
        const decoded = await ensureActionAuth(idToken);
        const batch = firestoreDb.batch();
        
        const productsRef = firestoreDb.collection('products');
        const snapshots = await Promise.all(productIds.map(id => productsRef.doc(id).get()));
        
        let deletedCount = 0;
        snapshots.forEach(snap => {
            if (snap.exists) {
                const data = snap.data();
                if (data?.sellerId === decoded.uid || decoded.role === 'admin' || decoded.role === 'superadmin') {
                    batch.update(snap.ref, { 
                        status: 'deleted',
                        updatedAt: FieldValue.serverTimestamp()
                    });
                    deletedCount++;
                }
            }
        });

        if (deletedCount > 0) {
            await batch.commit();
        }

        revalidateTag('products-featured');
        revalidateTag('products-sneakers');
        revalidateTag('active-listings-count');
        
        return { success: true, count: deletedCount };
    } catch (error: any) {
        console.error('Bulk delete error:', error);
        return { success: false, error: error.message };
    }
}

export async function activateProductAction(productId: string, idToken: string) {
    if (!productId || !idToken) return { success: false, error: 'Missing data' };
    try {
        const decoded = await ensureActionAuth(idToken);
        const docRef = firestoreDb.collection('products').doc(productId);
        const docSnap = await docRef.get();
        if (!docSnap.exists) return { success: false, error: 'Product not found' };
        
        const data = docSnap.data();
        if (data?.sellerId !== decoded.uid && decoded.role !== 'admin' && decoded.role !== 'superadmin') {
            return { success: false, error: 'Unauthorized' };
        }

        try {
            await assertNewListingsAllowed(data?.sellerId || decoded.uid, decoded.role);
        } catch (e: any) {
            return { success: false, error: e?.message || 'New listings are paused.' };
        }

        await docRef.update({
            status: 'available',
            isDraft: false,
            updatedAt: FieldValue.serverTimestamp()
        });

        revalidateTag('products-featured');
        revalidateTag('products-sneakers');
        revalidateTag('active-listings-count');
        
        return { success: true };
    } catch (error: any) {
        console.error('Activate product error:', error);
        return { success: false, error: error.message };
    }
}

export async function releaseProductHoldAction(productId: string, idToken: string) {
    if (!productId || !idToken) return { success: false, error: 'Invalid input' };

    try {
        const { uid: userId, role } = await ensureActionAuth(idToken);
        const docRef = firestoreDb.collection('products').doc(productId);

        return await firestoreDb.runTransaction(async (transaction: any) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists) throw new Error('Product not found');
            const data = docSnap.data();

            const isHolder = data?.heldBy === userId;
            const isSeller = data?.sellerId === userId;
            const isAdmin = ['admin', 'superadmin'].includes(role);

            if (!isHolder && !isSeller && !isAdmin) {
                throw new Error('Unauthorized to release this hold.');
            }

            transaction.update(docRef, {
                heldBy: FieldValue.delete(),
                holdExpiresAt: FieldValue.delete(),
                holdReason: FieldValue.delete(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return { success: true };
        });
    } catch (error: any) {
        console.error('Release hold error:', error);
        return { success: false, error: error.message };
    }
}

