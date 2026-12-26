import { notFound, redirect } from 'next/navigation';
import { firestoreDb } from '@/lib/firebase/admin';

export const dynamic = 'force-dynamic';

/**
 * Clean vanity handle route: /u/[handle] -> /seller/[uid]
 * Looks up users by `storeSlug` (case-insensitive lowercase).
 */
export default async function SellerHandlePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const slug = String(handle || '').trim().toLowerCase();

  if (!/^[a-z0-9-]{3,24}$/.test(slug)) {
    notFound();
  }

  const snap = await firestoreDb
    .collection('users')
    .where('storeSlug', '==', slug)
    .limit(1)
    .get();

  if (snap.empty) {
    notFound();
  }

  redirect(`/seller/${snap.docs[0].id}`);
}
