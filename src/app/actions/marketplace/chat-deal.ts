'use server';

import { firestoreDb } from '@/lib/firebase/admin';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import type { ChatDealState, DealStep } from '@/lib/messaging/deal-tracker';

const STEP_ORDER: DealStep[] = ['agreed', 'paid', 'shipped', 'completed'];

export async function startChatDealAction(
  idToken: string,
  conversationId: string,
  agreedPrice: number,
  fulfillment: 'pickup' | 'postage'
): Promise<{ success: boolean; error?: string; deal?: ChatDealState }> {
  try {
    const decoded = await verifyIdToken(idToken);
    const uid = decoded.uid;

    if (!conversationId || typeof conversationId !== 'string') {
      return { success: false, error: 'Invalid conversation.' };
    }
    const price = Math.round(Number(agreedPrice) * 100) / 100;
    if (!Number.isFinite(price) || price <= 0 || price > 100000) {
      return { success: false, error: 'Enter a valid agreed price.' };
    }
    if (fulfillment !== 'pickup' && fulfillment !== 'postage') {
      return { success: false, error: 'Invalid fulfillment method.' };
    }

    const convRef = firestoreDb.collection('conversations').doc(conversationId);
    const convSnap = await convRef.get();
    if (!convSnap.exists) {
      return { success: false, error: 'Conversation not found.' };
    }

    const data = convSnap.data() || {};
    const participants: string[] = Array.isArray(data.participantIds) ? data.participantIds : [];
    if (!participants.includes(uid) || participants.length < 2) {
      return { success: false, error: 'You are not a participant in this conversation.' };
    }

    // Determine sellerId from productContext if available, else participantIds[1] (convention in messages page)
    let sellerId: string = participants[1];
    if (data.productContext?.id) {
      const prodSnap = await firestoreDb.collection('products').doc(String(data.productContext.id)).get();
      if (prodSnap.exists && prodSnap.data()?.sellerId) {
        sellerId = String(prodSnap.data()!.sellerId);
      }
    }
    const buyerId = participants.find((p) => p !== sellerId) || participants[0];

    const deal: ChatDealState = {
      step: 'agreed',
      agreedPrice: price,
      fulfillment,
      sellerId,
      buyerId,
      updatedAt: new Date().toISOString(),
    };

    await convRef.update({ deal });
    return { success: true, deal };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not start deal.' };
  }
}

export async function advanceChatDealAction(
  idToken: string,
  conversationId: string,
  nextStep: DealStep,
  trackingNumber?: string,
  carrier?: ChatDealState['carrier']
): Promise<{ success: boolean; error?: string; deal?: ChatDealState }> {
  try {
    const decoded = await verifyIdToken(idToken);
    const uid = decoded.uid;

    const convRef = firestoreDb.collection('conversations').doc(conversationId);
    const convSnap = await convRef.get();
    if (!convSnap.exists) {
      return { success: false, error: 'Conversation not found.' };
    }

    const data = convSnap.data() || {};
    const existing = data.deal as ChatDealState | undefined;
    if (!existing) {
      return { success: false, error: 'No active deal in this conversation.' };
    }

    if (uid !== existing.sellerId && uid !== existing.buyerId) {
      return { success: false, error: 'Unauthorized.' };
    }

    const currIdx = STEP_ORDER.indexOf(existing.step);
    const nextIdx = STEP_ORDER.indexOf(nextStep);
    if (nextIdx !== currIdx + 1) {
      return { success: false, error: 'Invalid deal step transition.' };
    }

    // Strict role enforcement: only seller marks paid/shipped; only buyer marks completed
    if ((nextStep === 'paid' || nextStep === 'shipped') && uid !== existing.sellerId) {
      return { success: false, error: 'Only the seller can update payment and postage status.' };
    }
    if (nextStep === 'completed' && uid !== existing.buyerId) {
      return { success: false, error: 'Only the buyer can confirm delivery.' };
    }

    const cleanTracking = typeof trackingNumber === 'string' ? trackingNumber.trim().slice(0, 64) : undefined;
    const validCarrier: ChatDealState['carrier'] =
      carrier === 'auspost' || carrier === 'team_global_express' || carrier === 'sendle' || carrier === 'other'
        ? carrier
        : existing.carrier || 'auspost';

    const nextDeal: ChatDealState = {
      ...existing,
      step: nextStep,
      ...(cleanTracking ? { trackingNumber: cleanTracking, carrier: validCarrier } : {}),
      updatedAt: new Date().toISOString(),
    };

    await convRef.update({ deal: nextDeal });
    return { success: true, deal: nextDeal };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not update deal.' };
  }
}
