
'use server'

import { firestoreDb, admin as firebaseAdmin } from '@/lib/firebase/admin';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import { Product, Bid } from '@/lib/types';
import { sendNotification } from '@/services/notifications';
import { revalidatePath } from 'next/cache';
import { verifyActionCode } from '../auth/email-verification';
import { FieldValue } from 'firebase-admin/firestore';
import { scheduleIndexNow } from '@/lib/seo/indexnow';

export async function placeBidAction(
    productId: string,
    amount: number,
    idToken?: string,
    guestEmail?: string,
    verificationCode?: string,
    paymentMethodId?: string
) {
    try {
        let bidderId: string;
        let bidderName: string;
        let buyerEmail: string;

        if (idToken) {
            const decodedToken = await verifyIdToken(idToken);
            bidderId = decodedToken.uid;
            bidderName = decodedToken.name || 'User';
            buyerEmail = decodedToken.email || '';
        } else if (guestEmail && verificationCode) {
            // Verify guest email before proceeding
            const verifyResult = await verifyActionCode(guestEmail, verificationCode);
            if (!verifyResult.success) {
                return { success: false, error: verifyResult.error || "Verification failed" };
            }
            bidderId = `guest_${guestEmail.replace(/\./g, '_')}`;
            bidderName = `Guest (${guestEmail.split('@')[0]})`;
            buyerEmail = guestEmail;
        } else {
            return { success: false, error: "Authentication or Guest Verification required." };
        }
        // Seller-level and sitewide buyer blocks apply to bids and offers too.
        const { normalizeAuMobile } = await import('@/lib/checkout/guest-validation');
        const profile = idToken ? await firestoreDb.collection('users').doc(bidderId).get() : null;
        const who = { uid: idToken ? bidderId : null, mobile: normalizeAuMobile(profile?.exists ? profile.data()?.phoneNumber : null) };
        const { readBlocks } = await import('@/lib/checkout/blocks-server');
        const { assertNotBlocked } = await import('@/lib/checkout/blocks');

        const result = await firestoreDb.runTransaction(async (transaction: any) => {
            const productRef = firestoreDb.collection('products').doc(productId);
            const productSnap = await transaction.get(productRef);

            if (!productSnap.exists) {
                throw new Error('Product not found');
            }

            const product = productSnap.data() as Product;
            if (who.uid || who.mobile) assertNotBlocked(await readBlocks(who, [String(product.sellerId)], transaction), who, [String(product.sellerId)]);

            if (!product.isReverseBidding && product.isNegotiable === false) {
                throw new Error('This product does not accept bids or offers');
            }

            if (bidderId === product.sellerId) {
                throw new Error("You cannot bid on your own item.");
            }

            if (product.status === 'sold') {
                throw new Error("This item has already been sold.");
            }

            const currentBids = product.bids || [];

            if (product.floorPrice && amount < product.floorPrice) {
                throw new Error("This offer is below the seller's minimum acceptable offer.");
            }

            // Identify previous highest bidder for notification
            const sortedBids = [...currentBids].sort((a, b) => b.amount - a.amount);
            const previousHighestBid = sortedBids[0];

            const isAutoAccept = Boolean(product.autoAcceptPrice && amount >= product.autoAcceptPrice);
            const bidStatus = isAutoAccept ? 'accepted' : 'pending';

            const newBid: Bid = {
                id: crypto.randomUUID(),
                bidderId,
                bidderName: bidderName || 'Anonymous',
                amount,
                timestamp: firebaseAdmin.firestore.Timestamp.now() as any,
                status: bidStatus,
                paymentMethodId: paymentMethodId || undefined
            };

            if (isAutoAccept) {
                const updatedBids = [...currentBids, newBid].map((b: Bid) => {
                    if (b.id !== newBid.id && b.status === 'pending') {
                        return { ...b, status: 'rejected' as const };
                    }
                    return b;
                });
                transaction.update(productRef, {
                    bids: updatedBids,
                    acceptedBidId: newBid.id,
                    price: amount,
                    status: 'sold',
                    soldAt: firebaseAdmin.firestore.Timestamp.now()
                });

                // Create the Order document immediately inside the transaction
                const orderRef = firestoreDb.collection('orders').doc();
                const payIdReference = `AUTO-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

                const newOrder = {
                    groupOrderId: `GRP-AUTO-${Date.now()}`,
                    items: [{
                        id: productId,
                        title: product.title,
                        price: product.price,
                        discountedPrice: amount,
                        quantity: 1,
                        image: product.imageUrls?.[0] || '',
                        sellerId: product.sellerId,
                    }],
                    totalAmount: amount,
                    subtotal: amount,
                    shippingCost: 0, // Auto-accept usually implies pickup or free terms
                    taxAmount: 0,
                    buyerId: bidderId,
                    buyerEmail: buyerEmail || 'anonymous@benched.au',
                    buyerName: bidderName,
                    sellerId: product.sellerId,
                    sellerName: product.sellerName,
                    status: 'processing',
                    paymentStatus: 'pending',
                    paymentMethod: 'Auto-Accept Offer',
                    shippingMethod: 'pickup',
                    createdAt: firebaseAdmin.firestore.Timestamp.now(),
                    updatedAt: firebaseAdmin.firestore.Timestamp.now(),
                    payIdReference,
                    isAutoAccepted: true,
                    nudgeCount: 0,
                    lastNudgeAt: null,
                };
                transaction.set(orderRef, newOrder);
            } else {
                transaction.update(productRef, {
                    bids: firebaseAdmin.firestore.FieldValue.arrayUnion(newBid)
                });

                // Set negotiation hold for quantity 1 items
                if ((product.quantity || 0) === 1) {
                    const holdExpiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours for offers
                    transaction.update(productRef, {
                        heldBy: bidderId,
                        holdExpiresAt: firebaseAdmin.firestore.Timestamp.fromDate(holdExpiresAt),
                        holdReason: 'negotiation'
                    });
                }
            }

            return {
                newBid,
                isAutoAccept,
                sellerId: product.sellerId,
                productTitle: product.title,
                previousHighestBidderId: previousHighestBid?.bidderId !== bidderId ? previousHighestBid?.bidderId : null,
                previousHighestAmount: previousHighestBid?.amount
            };
        });

        // Notifications (outside transaction)

        if (result.isAutoAccept) {
            scheduleIndexNow([`https://benched.au/product/${productId}`]);
            // Notify Buyer it was accepted instantly
            await sendNotification(
                bidderId,
                'system',
                'Offer Auto-Accepted!',
                `Your offer of $${amount.toLocaleString()} for "${result.productTitle}" matched the seller's auto-accept price!`,
                `/profile/orders`
            );
            // Notify Seller
            await sendNotification(
                result.sellerId,
                'system',
                'Item Sold!',
                `Your item "${result.productTitle}" sold for $${amount.toLocaleString()} via Auto-Accept.`,
                `/sell/dashboard`
            );
        } else {
            // 1. Notify Seller
            await sendNotification(
                result.sellerId,
                'system',
                'New Offer Received',
                `You received a new offer of $${amount.toLocaleString()} for "${result.productTitle}".`,
                `/product/${productId}`
            );
        }

        // 2. Notify Previous Highest Bidder if outbid
        if (result.previousHighestBidderId && amount > (result.previousHighestAmount || 0)) {
            await sendNotification(
                result.previousHighestBidderId,
                'outbid',
                'You have been outbid!',
                `Someone placed a higher offer of $${amount.toLocaleString()} on "${result.productTitle}".`,
                `/product/${productId}`
            );
        }

        revalidatePath(`/product/${productId}`);
        return { success: true, bid: result.newBid };

    } catch (error: any) {
        console.error('Bid placement failed:', error);
        return { success: false, error: error.message || 'Failed to place offer.' };
    }
}

export async function acceptBidAction(productId: string, idToken: string, bidId: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const { uid: userId } = decodedToken;

        const result = await firestoreDb.runTransaction(async (transaction: any) => {
            const productRef = firestoreDb.collection('products').doc(productId);
            const productSnap = await transaction.get(productRef);

            if (!productSnap.exists) {
                throw new Error('Product not found');
            }

            const product = productSnap.data() as Product;

            // Check authorization: must be seller or admin
            const isSeller = product.sellerId === userId;
            const isStaff = ['admin', 'superadmin'].includes(decodedToken.role);

            if (!isSeller && !isStaff) {
                throw new Error('Unauthorized');
            }

            const bids = product.bids || [];
            const acceptedBid = bids.find(b => b.id === bidId);

            if (!acceptedBid) {
                throw new Error("Bid not found.");
            }

            // Update statuses
            const updatedBids = bids.map((bid: Bid) => {
                if (bid.id === bidId) {
                    return { ...bid, status: 'accepted' as const };
                }
                if (bid.status === 'pending') {
                    return { ...bid, status: 'rejected' as const };
                }
                return bid;
            });

            transaction.update(productRef, {
                bids: updatedBids,
                acceptedBidId: bidId,
                price: acceptedBid.amount,
                status: 'sold',
                soldAt: firebaseAdmin.firestore.FieldValue.serverTimestamp()
            });

            return {
                bidderId: acceptedBid.bidderId,
                productTitle: product.title,
                amount: acceptedBid.amount
            };
        });

        scheduleIndexNow([`https://benched.au/product/${productId}`]);

        // Notify Buyer
        await sendNotification(
            result.bidderId,
            'system',
            'Offer Accepted!',
            `Your offer of $${result.amount.toLocaleString()} for "${result.productTitle}" has been accepted!`,
            `/profile/orders`
        );

        revalidatePath(`/product/${productId}`);
        return { success: true, message: 'Offer accepted successfully.' };

    } catch (error: any) {
        console.error('Accept bid failed:', error);
        return { success: false, error: error.message || 'Failed to accept offer.' };
    }
}

export async function rejectBidAction(productId: string, idToken: string, bidId: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const { uid: userId } = decodedToken;

        const result = await firestoreDb.runTransaction(async (transaction: any) => {
            const productRef = firestoreDb.collection('products').doc(productId);
            const productSnap = await transaction.get(productRef);

            if (!productSnap.exists) {
                throw new Error('Product not found');
            }

            const product = productSnap.data() as Product;

            // Check authorization: must be seller or admin
            const isSeller = product.sellerId === userId;
            const isStaff = ['admin', 'superadmin'].includes(decodedToken.role);

            if (!isSeller && !isStaff) {
                throw new Error('Unauthorized');
            }

            const bids = product.bids || [];
            const bidIndex = bids.findIndex(b => b.id === bidId);

            if (bidIndex === -1) {
                throw new Error("Bid not found.");
            }

            const bidToReject = bids[bidIndex];

            // Call Stripe to cancel payment intent if necessary (placeholder for now as we don't have the secret key in this scope easily without importing)
            // Ideally, we would cancel the PaymentIntent here if it was authorized but not captured.
            // For Bidsy v1, marking as rejected is sufficient to prevent capture.

            bids[bidIndex] = { ...bidToReject, status: 'rejected' };

            transaction.update(productRef, { bids });

            return {
                bidderId: bidToReject.bidderId,
                productTitle: product.title,
                amount: bidToReject.amount
            };
        });

        // Notify Bidder
        await sendNotification(
            result.bidderId,
            'system',
            'Offer Declined',
            `Your offer of $${result.amount.toLocaleString()} for "${result.productTitle}" was declined.`,
            `/product/${productId}`
        );

        revalidatePath(`/product/${productId}`);
        return { success: true, message: 'Offer rejected.' };

    } catch (error: any) {
        console.error('Reject bid failed:', error);
        return { success: false, error: error.message || 'Failed to reject offer.' };
    }
}

export async function counterBidAction(
    productId: string,
    idToken: string,
    bidId: string,
    counterAmount: number
) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const sellerId = decodedToken.uid;
        const amount = Math.round(Number(counterAmount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
            return { success: false, error: 'Please enter a valid counter-offer amount.' };
        }

        const result = await firestoreDb.runTransaction(async (transaction: any) => {
            const productRef = firestoreDb.collection('products').doc(productId);
            const productSnap = await transaction.get(productRef);

            if (!productSnap.exists) throw new Error('Product not found');
            const product = productSnap.data() as Product;
            if (product.sellerId !== sellerId) throw new Error('Unauthorized: Only the seller can counter offers');

            const bids = product.bids || [];
            const target = bids.find((b) => b.id === bidId);
            if (!target) throw new Error('Offer not found');
            if (target.status !== 'pending') throw new Error('Offer is no longer pending');

            const updatedBids = bids.map((b) =>
                b.id === bidId ? { ...b, status: 'rejected' as const, counterAmount: amount } : b
            );
            transaction.update(productRef, { bids: updatedBids });

            return { bidderId: target.bidderId, productTitle: product.title };
        });

        await sendNotification(
            result.bidderId,
            'system',
            'Counter-Offer Received',
            `The seller countered your offer on "${result.productTitle}" with $${amount.toLocaleString()} AUD. View the listing to submit a new offer or message the seller.`,
            `/product/${productId}`
        );

        revalidatePath(`/product/${productId}`);
        return { success: true, message: `Counter-offer of $${amount.toLocaleString()} sent.` };
    } catch (error: any) {
        console.error('Counter bid failed:', error);
        return { success: false, error: error.message || 'Failed to send counter-offer.' };
    }
}

export async function getSellerProductsWithOffers(idToken: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const sellerId = decodedToken.uid;

        // Query products by this seller that handle bids (reverse bidding or negotiable or untimed)
        // We can't easily query inside the 'bids' array for status='pending' without a collection group index or complex querying.
        // Instead, we'll fetch the seller's active products and filter in memory for those with pending bids.
        // Optimisation: We could add a 'hasPendingBids' flag to the product document in the future.

        const productsRef = firestoreDb.collection('products');
        const snapshot = await productsRef
            .where('sellerId', '==', sellerId)
            .where('status', 'in', ['available', 'active'])
            // We might need to check 'available' or whatever the active status is. 
            // Based on types.ts, status is 'available' | 'sold' ...
            .get();

        const productsWithOffers: Product[] = [];

        snapshot.docs.forEach((doc: firebaseAdmin.firestore.QueryDocumentSnapshot) => {
            const product = { id: doc.id, ...doc.data() } as Product;
            const hasPendingBids = product.bids?.some(bid => bid.status === 'pending');

            if (hasPendingBids) {
                productsWithOffers.push(product);
            }
        });

        return productsWithOffers;

    } catch (error) {
        console.error('Error fetching products with offers:', error);
        return [];
    }
}

export async function resetOffersAction(productId: string, idToken: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const { uid: userId } = decodedToken;

        const result = await firestoreDb.runTransaction(async (transaction: any) => {
            const productRef = firestoreDb.collection('products').doc(productId);
            const productSnap = await transaction.get(productRef);

            if (!productSnap.exists) {
                throw new Error('Product not found');
            }

            const product = productSnap.data() as Product;

            if (product.sellerId !== userId) {
                throw new Error('Unauthorized');
            }

            const activeBids = product.bids || [];
            if (activeBids.length === 0) {
                return { success: true, message: 'No offers to reset.' };
            }

            // Archive all bids that are not already accepted/sold (which shouldn't happen here anyway as we filter for available products usually)
            // But strict logic: pending/rejected -> archived.
            const updatedBids = activeBids.map((bid: Bid) => {
                if (['pending', 'rejected'].includes(bid.status)) {
                    return { ...bid, status: 'archived' as const };
                }
                return bid;
            });

            transaction.update(productRef, { bids: updatedBids });

            return {
                success: true,
                bidsToNotify: activeBids.filter(b => b.status === 'pending')
            };
        });

        if (result.success && result.bidsToNotify) {
            // Notify pending bidders
            await Promise.all(result.bidsToNotify.map((bid: Bid) =>
                sendNotification(
                    bid.bidderId,
                    'system',
                    'Offer Cancelled',
                    `The seller has reset offers for "${productId}". Your offer has been removed.`,
                    `/product/${productId}`
                )
            ));
        }

        revalidatePath(`/product/${productId}`);
        return { success: true, message: 'All offers have been reset.' };

    } catch (error: any) {
        console.error('Reset offers failed:', error);
        return { success: false, error: error.message || 'Failed to reset offers.' };
    }
}
