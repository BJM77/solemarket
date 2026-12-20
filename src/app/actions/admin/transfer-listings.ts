'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { FieldValue } from 'firebase-admin/firestore';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';

const BATCH_LIMIT = 400;

export interface TransferTargetUser {
  uid: string;
  displayName: string;
  email: string;
  storeName?: string;
}

/**
 * Super-admin only: list users who can receive transferred listings.
 */
export async function listTransferTargetsAction(
  idToken: string
): Promise<{ success: true; users: TransferTargetUser[] } | { success: false; error: string }> {
  try {
    const decoded = await requireAdminAction(idToken);
    if (decoded.role !== 'superadmin') {
      return { success: false, error: 'Only a super admin can transfer listings.' };
    }

    const snap = await firestoreDb.collection('users').limit(250).get();
    const users: TransferTargetUser[] = snap.docs
      .map((doc: any) => {
        const d = doc.data() || {};
        return {
          uid: doc.id,
          displayName: String(d.displayName || d.storeName || d.email || doc.id),
          email: String(d.email || ''),
          ...(d.storeName ? { storeName: String(d.storeName) } : {}),
        };
      })
      .sort((a: TransferTargetUser, b: TransferTargetUser) =>
        a.displayName.localeCompare(b.displayName)
      );

    return { success: true, users };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to load users.' };
  }
}

/**
 * Super-admin only: transfer one or many listings to another user.
 * Automatically chunks writes in batches of 400 to stay well under Firestore's 500-op limit.
 */
export async function transferListingsAction(
  idToken: string,
  productIds: string[],
  targetUserId: string
): Promise<{ success: true; count: number; targetName: string } | { success: false; error: string }> {
  try {
    const decoded = await requireAdminAction(idToken);
    if (decoded.role !== 'superadmin') {
      return { success: false, error: 'Only a super admin can transfer listings.' };
    }

    const cleanIds = Array.from(new Set((productIds || []).filter(Boolean).map(String)));
    const targetUid = String(targetUserId || '').trim();
    if (cleanIds.length === 0) {
      return { success: false, error: 'Select at least one listing to transfer.' };
    }
    if (!targetUid) {
      return { success: false, error: 'Select a target user.' };
    }

    const targetRef = firestoreDb.collection('users').doc(targetUid);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
      return { success: false, error: 'Target user not found.' };
    }

    const targetData = targetSnap.data() || {};
    const targetName = String(targetData.storeName || targetData.displayName || targetData.email || 'Seller');
    const targetAvatar = String(targetData.photoURL || '');
    const targetVerified = Boolean(targetData.isVerified || targetData.verified);
    const targetSales = Number(targetData.totalSales || 0);

    let transferredCount = 0;
    for (let i = 0; i < cleanIds.length; i += BATCH_LIMIT) {
      const chunk = cleanIds.slice(i, i + BATCH_LIMIT);
      const refs = chunk.map((id) => firestoreDb.collection('products').doc(id));
      const snaps = await firestoreDb.getAll(...refs);
      const batch = firestoreDb.batch();
      let batchCount = 0;

      for (const snap of snaps) {
        if (!snap.exists) continue;
        batch.update(snap.ref, {
          sellerId: targetUid,
          sellerName: targetName,
          sellerAvatar: targetAvatar,
          sellerVerified: targetVerified,
          sellerCompletedSales: targetSales,
          heldBy: FieldValue.delete(),
          holdExpiresAt: FieldValue.delete(),
          holdReason: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        batchCount++;
      }

      if (batchCount > 0) {
        await batch.commit();
        transferredCount += batchCount;
      }
    }

    revalidatePath('/');
    revalidatePath('/browse');
    revalidatePath('/cards');
    revalidatePath('/shoes');
    revalidatePath('/admin/products');
    revalidateTag('products-featured');

    return { success: true, count: transferredCount, targetName };
  } catch (err: any) {
    console.error('transferListingsAction failed:', err);
    return { success: false, error: err?.message || 'Failed to transfer listings.' };
  }
}
