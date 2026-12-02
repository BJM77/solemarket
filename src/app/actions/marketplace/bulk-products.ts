
'use server';

import * as admin from 'firebase-admin';
import { firestoreDb } from '@/lib/firebase/admin';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import type { Product, UserProfile } from '@/lib/types';
import { assertNewListingsAllowed } from '@/lib/super-seller/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { listingPriceError } from '@/lib/listings/listing-price';

type BulkCreateProductData = {
    title: string;
    description: string;
    price: number;
    category: string;
    subCategory?: string;
    condition: string;
    quantity: number;
    imageUrls: string[];
    size?: string;
    brand?: string;
    styleCode?: string;
    colorway?: string;
    year?: number;
};

export type BulkCreateProductResult =
    | { success: true; count: number; }
    | { success: false; error: string; };

export async function bulkCreateProductsFromCSV(
    idToken: string,
    productsData: BulkCreateProductData[]
): Promise<BulkCreateProductResult> {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const userRef = firestoreDb.collection('users').doc(decodedToken.uid);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            return { success: false, error: 'User profile not found.' };
        }

        const userProfile = userSnap.data() as UserProfile;

        const unpriced = productsData.findIndex((p) => listingPriceError((p as any).price) !== null);
        if (unpriced !== -1) {
            return { success: false, error: `Row ${unpriced + 1}: ${listingPriceError(undefined)}` };
        }

        if (userProfile.role !== 'superadmin' && userProfile.canSell !== true) {
            return { success: false, error: 'You do not have permission to list products.' };
        }

        if (userProfile.role !== 'superadmin' && userProfile.role !== 'admin') {
            try {
                await assertNewListingsAllowed(decodedToken.uid, userProfile.role);
            } catch (e: any) {
                return { success: false, error: e?.message || 'New listings are paused.' };
            }
        }

        const batch = firestoreDb.batch();
        const productsCollection = firestoreDb.collection("products");

        productsData.forEach(productData => {
            const docRef = productsCollection.doc(); // Auto-generate ID

            const finalData: Product = {
                ...(productData as Omit<Product, 'id' | 'sellerId' | 'sellerName' | 'sellerAvatar' | 'status' | 'isDraft' | 'createdAt' | 'updatedAt'>),
                id: docRef.id,
                sellerId: decodedToken.uid,
                sellerName: userProfile.displayName,
                sellerAvatar: userProfile.photoURL,
                sellerIsSuperSeller: Boolean(userProfile.abn && String(userProfile.abn).replace(/\D/g, '').length === 11),
                status: 'available',
                isDraft: false,
                createdAt: admin.firestore.FieldValue.serverTimestamp() as any,
                updatedAt: admin.firestore.FieldValue.serverTimestamp() as any,
            };

            batch.set(docRef, finalData);
        });

        await batch.commit();

        revalidatePath('/browse');
        revalidateTag('products');
        revalidatePath('/sell/dashboard');
        revalidatePath(`/profile/listings`);

        return { success: true, count: productsData.length };

    } catch (error: any) {
        console.error("Error bulk creating products:", error);
        return { success: false, error: error.message || 'An unexpected error occurred during bulk creation.' };
    }
}
