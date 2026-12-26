'use server';

import { revalidatePath } from 'next/cache';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';

export async function resetAllProductViewsAction(
  idToken: string
): Promise<{ success: true; count: number } | { success: false; error: string }> {
  try {
    await requireAdminAction(idToken);

    const snapshot = await firestoreDb
      .collection('products')
      .where('views', '>', 0)
      .select('views')
      .get();

    if (snapshot.empty) {
      return { success: true, count: 0 };
    }

    const docs = snapshot.docs;
    const BATCH_LIMIT = 450;
    for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
      const batch = firestoreDb.batch();
      const chunk = docs.slice(i, i + BATCH_LIMIT);
      for (const doc of chunk) {
        batch.update(doc.ref, { views: 0, uniqueViews: 0 });
      }
      await batch.commit();
    }

    revalidatePath('/');
    revalidatePath('/browse');
    revalidatePath('/cards');
    revalidatePath('/shoes');

    return { success: true, count: docs.length };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reset product views' };
  }
}
