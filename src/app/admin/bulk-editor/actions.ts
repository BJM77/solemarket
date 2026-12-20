'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { getAllProducts } from '@/services/product-service';
import { firestoreDb } from '@/lib/firebase/admin';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import { scheduleIndexNow } from '@/lib/seo/indexnow';

const BATCH_LIMIT = 400;

export async function getProductsForBulkEdit(idToken: string, sellerId?: string) {
    // Sellers may load only their own listings; the all-listings view is admin only.
    const decoded = await verifyIdToken(idToken);
    const isAdmin = decoded.role === 'admin' || decoded.role === 'superadmin';
    if (!isAdmin && (!sellerId || sellerId !== decoded.uid)) throw new Error('Permission denied.');
    try {
        let products;
        if (sellerId) {
            const productsRef = firestoreDb.collection('products');
            const snapshot = await productsRef.where('sellerId', '==', sellerId).get();
            products = snapshot.docs.map((doc: any) => {
                const data = doc.data();
                const serialized: any = { id: doc.id };
                for (const key in data) {
                    if (data[key] && typeof data[key].toDate === 'function') {
                        serialized[key] = data[key].toDate().toISOString();
                    } else {
                        serialized[key] = data[key];
                    }
                }
                return serialized;
            });
        } else {
            products = await getAllProducts();
        }
        return products;
    } catch (error) {
        console.error('Error fetching products for bulk edit:', error);
        throw error;
    }
}

export async function bulkUpdateProducts(
    productIds: string[],
    updates: {
        price?: number;
        condition?: string;
        status?: string;
        category?: string;
        subCategory?: string;
    },
    idToken: string
) {
    try {
        if (!idToken) {
            return { success: false, message: "Authentication required." };
        }
        const decodedToken = await verifyIdToken(idToken);
        const userId = decodedToken.uid;
        const isAdmin = decodedToken.role === 'admin' || decodedToken.role === 'superadmin';

        const ids = Array.from(new Set((productIds || []).filter(Boolean).map(String)));
        if (ids.length === 0) {
            return { success: false, message: "No products selected." };
        }

        const updateData: any = {};
        if (typeof updates.price === 'number' && Number.isFinite(updates.price) && updates.price >= 0) {
            updateData.price = updates.price;
        }
        if (updates.condition) updateData.condition = updates.condition;
        if (updates.status) updateData.status = updates.status;
        if (updates.category) updateData.category = updates.category;
        if (updates.subCategory) updateData.subCategory = updates.subCategory;

        if (Object.keys(updateData).length === 0) {
            return { success: false, message: "No update fields provided." };
        }

        const authorizedIds: string[] = [];
        for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
            const chunk = ids.slice(i, i + BATCH_LIMIT);
            const refs = chunk.map((id) => firestoreDb.collection('products').doc(id));
            const snaps = await firestoreDb.getAll(...refs);
            const batch = firestoreDb.batch();
            let countInBatch = 0;

            for (const snap of snaps) {
                if (!snap.exists) continue;
                const data = snap.data();
                if (isAdmin || data?.sellerId === userId) {
                    batch.update(snap.ref, updateData);
                    authorizedIds.push(snap.id);
                    countInBatch++;
                }
            }
            if (countInBatch > 0) {
                await batch.commit();
            }
        }

        if (authorizedIds.length === 0) {
            return { success: false, message: "No authorized products found to update." };
        }

        if (updates.price !== undefined || updates.status !== undefined) {
            scheduleIndexNow(authorizedIds.map((id) => `https://benched.au/product/${id}`));
        }

        revalidatePath('/');
        revalidatePath('/browse');
        revalidatePath('/cards');
        revalidatePath('/shoes');
        revalidateTag('products-featured');
        revalidateTag('active-listings-count');

        return { success: true, message: `${authorizedIds.length} products updated successfully.` };
    } catch (error: any) {
        console.error("Error in bulkUpdateProducts:", error);
        return { success: false, message: error.message || "An unexpected error occurred during the bulk update." };
    }
}

export async function bulkDeleteProducts(productIds: string[], idToken: string) {
    try {
        if (!idToken) return { success: false, message: "Authentication required." };
        const decodedToken = await verifyIdToken(idToken);
        const userId = decodedToken.uid;
        const isAdmin = decodedToken.role === 'admin' || decodedToken.role === 'superadmin';

        const ids = Array.from(new Set((productIds || []).filter(Boolean).map(String)));
        if (ids.length === 0) return { success: false, message: "No products selected." };

        const deletedIds: string[] = [];
        for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
            const chunk = ids.slice(i, i + BATCH_LIMIT);
            const refs = chunk.map((id) => firestoreDb.collection('products').doc(id));
            const snaps = await firestoreDb.getAll(...refs);
            const batch = firestoreDb.batch();
            let countInBatch = 0;

            for (const snap of snaps) {
                if (!snap.exists) continue;
                const data = snap.data();
                if (isAdmin || data?.sellerId === userId) {
                    batch.delete(snap.ref);
                    deletedIds.push(snap.id);
                    countInBatch++;
                }
            }

            if (countInBatch > 0) {
                await batch.commit();
            }
        }

        if (deletedIds.length === 0) {
            return { success: false, message: "No authorized products found to delete." };
        }

        scheduleIndexNow(deletedIds.map((id) => `https://benched.au/product/${id}`));
        revalidatePath('/');
        revalidatePath('/browse');
        revalidatePath('/cards');
        revalidatePath('/shoes');
        revalidateTag('products-featured');
        revalidateTag('active-listings-count');

        return { success: true, message: `${deletedIds.length} products deleted successfully.` };
    } catch (error: any) {
        console.error("Error in bulkDeleteProducts:", error);
        return { success: false, message: error.message || "Failed to delete products." };
    }
}
