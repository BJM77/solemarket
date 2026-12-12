'use server';

/**
 * Priget Server Actions
 * Market data fetching and price updates
 */

import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';
import { ebayService, optimizeSearchQuery } from '@/services/ebay';
import { MarketData, BatchProcessResult, PriceFlag } from '@/types/priget';
import { Timestamp } from 'firebase-admin/firestore';

/**
 * Fetch market data for a single product from eBay
 */
export async function getMarketData(idToken: string, productId: string): Promise<MarketData | null> {
    await requireAdminAction(idToken);
    return fetchMarketData(productId);
}

async function fetchMarketData(productId: string): Promise<MarketData | null> {
    try {
        // Get product details
        const productDoc = await firestoreDb.collection('products').doc(productId).get();

        if (!productDoc.exists) {
            throw new Error('Product not found');
        }

        const product = productDoc.data();
        const productTitle = product?.title || '';

        // Optimize search query
        const searchQuery = await optimizeSearchQuery(productTitle);

        // Search eBay for sold items
        const results = await ebayService.searchSoldItems(searchQuery, 10);

        if (results.length === 0) {
            return null;
        }

        // Calculate market data
        const averageSoldPrice = ebayService.calculateAveragePrice(results);
        const lastSoldDate = ebayService.getLastSoldDate(results);
        const suggestedPrice = Math.round(averageSoldPrice * 0.95 * 100) / 100; // 5% below average

        const now = Timestamp.now();
        const marketData: any = {
            lastCheckedAt: { seconds: now.seconds, nanoseconds: now.nanoseconds },
            averageSoldPrice,
            lastSoldDate,
            suggestedPrice,
            ebayLink: `https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(searchQuery)}&LH_Sold=1`,
            sampleSize: results.length,
        };

        // Update product with market data
        const updateNow = Timestamp.now();
        await firestoreDb.collection('products').doc(productId).update({
            marketData,
            updatedAt: { seconds: updateNow.seconds, nanoseconds: updateNow.nanoseconds },
        });

        return marketData;
    } catch (error) {
        console.error(`Error fetching market data for ${productId}:`, error);
        return null;
    }
}

/**
 * Batch fetch market data with rate limiting
 */
export async function batchGetMarketData(
    idToken: string,
    productIds: string[],
    batchSize: number = 5,
    cooldownMs: number = 3000
): Promise<BatchProcessResult[]> {
    await requireAdminAction(idToken);
    if (!Array.isArray(productIds) || productIds.length > 200) throw new Error('Too many products.');
    batchSize = Math.min(Math.max(1, Number(batchSize) || 5), 10);
    cooldownMs = Math.max(1000, Number(cooldownMs) || 3000);
    const results: BatchProcessResult[] = [];

    for (let i = 0; i < productIds.length; i += batchSize) {
        const batch = productIds.slice(i, i + batchSize);

        // Process batch in parallel
        const batchPromises = batch.map(async (productId) => {
            try {
                const marketData = await fetchMarketData(productId);
                return {
                    productId,
                    success: marketData !== null,
                    marketData: marketData || undefined,
                };
            } catch (error: any) {
                return {
                    productId,
                    success: false,
                    error: error.message,
                };
            }
        });

        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);

        // Cooldown between batches (except for last batch)
        if (i + batchSize < productIds.length) {
            await new Promise(resolve => setTimeout(resolve, cooldownMs));
        }
    }

    return results;
}

/**
 * Update product price
 */
export async function updateProductPrice(
    idToken: string,
    productId: string,
    newPrice: number
): Promise<void> {
    await requireAdminAction(idToken);
    if (typeof newPrice !== 'number' || !(newPrice > 0) || newPrice > 100000) throw new Error('Invalid price.');
    await setPrice(productId, newPrice);
}

async function setPrice(productId: string, newPrice: number): Promise<void> {
    await firestoreDb.collection('products').doc(productId).update({
        price: newPrice,
        updatedAt: Timestamp.now(),
    });
}

/**
 * Bulk update prices to suggested values
 */
export async function bulkUpdateToSuggested(idToken: string, productIds: string[]): Promise<number> {
    await requireAdminAction(idToken);
    if (!Array.isArray(productIds) || productIds.length > 500) throw new Error('Too many products.');
    let updatedCount = 0;

    for (const productId of productIds) {
        try {
            const productDoc = await firestoreDb.collection('products').doc(productId).get();
            const product = productDoc.data();

            if (product?.marketData?.suggestedPrice) {
                await setPrice(productId, product.marketData.suggestedPrice);
                updatedCount++;
            }
        } catch (error) {
            console.error(`Error updating price for ${productId}:`, error);
        }
    }

    return updatedCount;
}



/**
 * Get products for Priget dashboard
 */
export async function getPrigetProducts(idToken: string, limit: number = 50) {
    await requireAdminAction(idToken);
    limit = Math.min(Math.max(1, Number(limit) || 50), 200);
    const snapshot = await firestoreDb
        .collection('products')
        .orderBy('createdAt', 'desc')
        .limit(limit)
        .get();

    return snapshot.docs.map((doc: any) => ({
        id: doc.id,
        ...doc.data(),
    }));
}
