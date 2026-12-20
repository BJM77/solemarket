import 'server-only';

import { firestoreDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { sendNotification } from '@/services/notifications';
import { getSellerEmail } from '@/lib/server/seller-email';
import type { Bid, Product, UserProfile } from '@/lib/types';

export async function internalHoldProduct(
  productId: string,
  userId: string,
  durationMinutes: number,
  reason: 'checkout' | 'negotiation' | 'enquiry'
) {
  const safeDuration = Math.min(30, Math.max(1, Math.floor(Number(durationMinutes) || 5)));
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

    const holdExpiresAt = new Date(now.getTime() + safeDuration * 60 * 1000);
    const updateData: any = {
      heldBy: userId,
      holdExpiresAt: Timestamp.fromDate(holdExpiresAt),
      holdReason: reason,
      updatedAt: FieldValue.serverTimestamp(),
    };

    transaction.update(docRef, updateData);

    const holdSnap = await transaction.get(holdDocRef);
    const currentCount = holdSnap.exists ? (holdSnap.data()?.holdCount || 0) : 0;

    transaction.set(
      holdDocRef,
      {
        userId,
        productId,
        expiresAt: Timestamp.fromDate(holdExpiresAt),
        reason,
        holdCount: currentCount + 1,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return { success: true, expiresAt: holdExpiresAt };
  });
}

export async function rejectAllBidsForProduct(productId: string, _reason: string = 'Listing removed') {
  try {
    await firestoreDb.runTransaction(async (transaction: any) => {
      const productRef = firestoreDb.collection('products').doc(productId);
      const productSnap = await transaction.get(productRef);

      if (!productSnap.exists) return;

      const product = productSnap.data() as Product;
      const bids = product.bids || [];

      if (bids.length === 0) return;

      const updatedBids = bids.map((bid: Bid) => {
        if (bid.status === 'pending') {
          return { ...bid, status: 'rejected' as const };
        }
        return bid;
      });

      transaction.update(productRef, { bids: updatedBids });

      const pendingBidders = bids.filter((b) => b.status === 'pending');
      for (const bid of pendingBidders) {
        await sendNotification(
          bid.bidderId,
          'system',
          'Offer Declined',
          `The listing for "${product.title}" has been removed. Your offer of $${bid.amount.toLocaleString()} was declined.`,
          `/browse`
        );
      }
    });
    return { success: true };
  } catch (error) {
    console.error('Error rejecting all bids:', error);
    return { success: false, error: 'Failed to notify bidders' };
  }
}

export async function triggerReviewNudge(productId: string, buyerUid: string) {
  if (!productId || !buyerUid) return;

  try {
    const productRef = firestoreDb.collection('products').doc(productId);
    const productSnap = await productRef.get();
    if (!productSnap.exists) return;
    const product = productSnap.data() as Product;

    const buyerRef = firestoreDb.collection('users').doc(buyerUid);
    const buyerSnap = await buyerRef.get();
    if (!buyerSnap.exists) return;
    const buyer = buyerSnap.data() as UserProfile;

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://benched.au';
    const reviewLink = `${siteUrl}/product/${productId}#review-form`;

    await sendNotification(
      buyerUid,
      'system',
      'Leave a Review ⭐️',
      `How was your experience buying the ${product.title}? Leave a review for the seller!`,
      `/product/${productId}`
    );

    if (buyer.email) {
      const { sendReviewNudgeEmail } = await import('@/lib/email');
      await sendReviewNudgeEmail({
        to: buyer.email,
        buyerName: buyer.displayName || 'Buyer',
        productTitle: product.title,
        reviewLink,
      });
    }

    console.log(`Review nudge triggered for buyer ${buyerUid} on product ${productId}`);
  } catch (error) {
    console.error('Error triggering review nudge:', error);
  }
}

export async function nudgePendingSellers() {
  try {
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

    const snapshot = await firestoreDb
      .collection('products')
      .where('enquiryStatus', '==', 'pending')
      .where('updatedAt', '<=', Timestamp.fromDate(threeDaysAgo))
      .limit(50)
      .get();

    console.log(`Found ${snapshot.size} pending listings to nudge.`);

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://benched.au';
    const dashboardLink = `${siteUrl}/sell/dashboard`;

    for (const doc of snapshot.docs) {
      const product = doc.data() as Product;

      const lastNudgeAt = (product as any).lastGhostNudgeAt?.toDate();
      if (lastNudgeAt) {
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        if (lastNudgeAt > oneWeekAgo) continue;
      }

      const sellerEmail = await getSellerEmail(product.sellerId);
      if (sellerEmail) {
        const { sendSellerGhostNudgeEmail } = await import('@/lib/email');
        await sendSellerGhostNudgeEmail({
          to: sellerEmail,
          sellerName: product.sellerName || 'Seller',
          productTitle: product.title,
          dashboardLink,
        });

        await doc.ref.update({
          lastGhostNudgeAt: FieldValue.serverTimestamp(),
        });
      }
    }

    return { success: true, count: snapshot.size };
  } catch (error: any) {
    console.error('Error nudging pending sellers:', error);
    return { success: false, error: error.message };
  }
}
