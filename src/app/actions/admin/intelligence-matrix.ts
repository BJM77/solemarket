'use server';

import { revalidatePath } from 'next/cache';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';
import { isCardCategory } from '@/lib/constants/marketplace';
import { isCoinListing } from '@/lib/coin-listings';
import { isPokemonListing } from '@/lib/pokemon-listings';

export interface IntelligenceListingRow {
  id: string;
  title: string;
  category: string;
  price: number;
  views: number;
  uniqueViews: number;
  pendingOffers: number;
  highestOffer: number;
  daysListed: number;
  tier: string | null;
  velocityScore: number;
  suggestion: string;
  recommendedPrice: number | null;
  recommendedTier: 'bronze' | 'silver' | 'gold' | null;
}

export interface PriceBandMetric {
  band: string;
  activeCount: number;
  soldCount: number;
  avgViews: number;
  totalValue: number;
}

export interface TierPerformanceRow {
  tier: string;
  count: number;
  avgPrice: number;
  avgViews: number;
  totalValue: number;
}

export interface WtbDemandRow {
  id: string;
  title: string;
  maxPrice: number;
  category: string;
  matchingLiveCount: number;
}

export interface SellerMetricRow {
  sellerId: string;
  sellerName: string;
  activeCount: number;
  soldCount: number;
  inventoryValue: number;
  totalViews: number;
}

export interface VisitorPageHit {
  path: string;
  at: string;
  durationSec: number;
}

export interface VisitorSearchHit {
  query: string;
  at: string;
}

export interface RecentVisitorRow {
  visitorId: string;
  userLabel: string;
  isAuthenticated: boolean;
  device: string;
  sourceCategory: string;
  sourceDetail: string;
  lastSeenAt: string;
  pages: VisitorPageHit[];
  searches: VisitorSearchHit[];
  totalDurationSec: number;
}

export interface SourceBreakdownRow {
  category: string;
  count: number;
}

export interface IntelligenceMatrixReport {
  generatedAt: string;
  kpis: {
    activeListings: number;
    activeCards: number;
    activeShoes: number;
    soldListings: number;
    activeInventoryValue: number;
    realizedGmv: number;
    sellThroughRatePct: number;
    avgOrderValue: number;
    totalViews: number;
    totalUniqueViews: number;
    avgViewsPerListing: number;
    pendingOffersCount: number;
    pendingOffersValue: number;
    activeChatDeals: number;
    activeChatDealsValue: number;
    openWtbCount: number;
    openWtbBudget: number;
    totalUsers: number;
  };
  forecast: {
    avgDaysToSell: number | null;
    soldLast30dCount: number;
    soldLast30dGmv: number;
    projected30dConservative: number;
    projected30dExpected: number;
    projected30dOptimistic: number;
    inventoryHealthScore: number;
    healthBreakdown: {
      multiPhotoPct: number;
      freshListingsPct: number;
      pricedCleanlyPct: number;
      describedWellPct: number;
    };
  };
  funnel: {
    totalViews: number;
    uniqueViewers: number;
    offersAndDeals: number;
    completedSales: number;
  };
  priceBands: PriceBandMetric[];
  tierPerformance: TierPerformanceRow[];
  hotListings: IntelligenceListingRow[];
  staleOpportunities: IntelligenceListingRow[];
  wtbDemand: WtbDemandRow[];
  topSellers: SellerMetricRow[];
  recentVisitors: RecentVisitorRow[];
  sourceBreakdown: SourceBreakdownRow[];
}

function toMs(raw: any): number {
  if (!raw) return 0;
  if (typeof raw.toMillis === 'function') return raw.toMillis();
  if (typeof raw._seconds === 'number') return raw._seconds * 1000;
  if (typeof raw.seconds === 'number') return raw.seconds * 1000;
  if (raw instanceof Date) return raw.getTime();
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function getIntelligenceMatrixAction(
  idToken: string
): Promise<{ success: true; data: IntelligenceMatrixReport } | { success: false; error: string }> {
  try {
    await requireAdminAction(idToken);

    const [productsSnap, ordersSnap, usersCountSnap, convSnap, wtbSnap, visitorsSnap] = await Promise.all([
      firestoreDb.collection('products').limit(2000).get(),
      firestoreDb.collection('orders').limit(500).get(),
      firestoreDb.collection('users').count().get(),
      firestoreDb.collection('conversations').limit(300).get(),
      firestoreDb.collection('wanted_listings').limit(100).get(),
      firestoreDb.collection('analytics_visitors').orderBy('lastSeenMs', 'desc').limit(50).get().catch(() => ({ docs: [] })),
    ]);

    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const thirtyDaysAgoMs = nowMs - 30 * dayMs;

    const activeProducts: any[] = [];
    const soldProducts: any[] = [];

    for (const doc of productsSnap.docs) {
      const d = doc.data() || {};
      if (d.isDraft === true || d.status === 'deleted') continue;
      if (isCoinListing(d as any) || isPokemonListing(d as any)) continue;
      const item = { id: doc.id, ...d };
      if (d.status === 'sold') {
        soldProducts.push(item);
      } else if (d.status === 'available' || d.status === 'on_hold') {
        activeProducts.push(item);
      }
    }

    let activeCards = 0;
    let activeShoes = 0;
    let activeInventoryValue = 0;
    let totalViews = 0;
    let totalUniqueViews = 0;
    let pendingOffersCount = 0;
    let pendingOffersValue = 0;

    let multiPhotoCount = 0;
    let freshCount = 0;
    let pricedCleanCount = 0;
    let describedCount = 0;

    const bandDefs = [
      { label: 'Under $15', min: 0, max: 15 },
      { label: '$15–$49', min: 15, max: 50 },
      { label: '$50–$149', min: 50, max: 150 },
      { label: '$150–$499', min: 150, max: 500 },
      { label: '$500+', min: 500, max: Infinity },
    ];
    const bandStats = bandDefs.map((b) => ({
      band: b.label,
      activeCount: 0,
      soldCount: 0,
      viewsSum: 0,
      totalValue: 0,
    }));

    const tierMap = new Map<string, { count: number; priceSum: number; viewsSum: number }>();
    const sellerMap = new Map<string, SellerMetricRow>();

    const scoredListings: IntelligenceListingRow[] = [];

    for (const p of activeProducts) {
      const price = Number(p.price || 0);
      const views = Number(p.views || 0);
      const uniqueViews = Number(p.uniqueViews || 0);
      const createdMs = toMs(p.createdAt) || nowMs;
      const daysListed = Math.max(0, Math.floor((nowMs - createdMs) / dayMs));
      const isCard = isCardCategory(p.category);

      if (isCard) activeCards++;
      else activeShoes++;

      activeInventoryValue += price;
      totalViews += views;
      totalUniqueViews += uniqueViews;

      if (Array.isArray(p.imageUrls) && p.imageUrls.length >= 2) multiPhotoCount++;
      if (daysListed <= 30) freshCount++;
      if (price > 0) pricedCleanCount++;
      if (typeof p.description === 'string' && p.description.trim().length >= 25) describedCount++;

      const bids = Array.isArray(p.bids) ? p.bids : [];
      const pendingBids = bids.filter((b: any) => b?.status === 'pending');
      const highestOffer = pendingBids.reduce((m: number, b: any) => Math.max(m, Number(b.amount || 0)), 0);
      pendingOffersCount += pendingBids.length;
      pendingOffersValue += pendingBids.reduce((s: number, b: any) => s + Number(b.amount || 0), 0);

      // Price band
      const bIdx = bandDefs.findIndex((b) => price >= b.min && price < b.max);
      if (bIdx >= 0) {
        bandStats[bIdx].activeCount++;
        bandStats[bIdx].viewsSum += views;
        bandStats[bIdx].totalValue += price;
      }

      // Tier stats
      const rawTier = typeof p.multiCardTier === 'string' && p.multiCardTier ? p.multiCardTier.toLowerCase() : 'standard';
      const tierLabel =
        rawTier === 'gold'
          ? 'Gold'
          : rawTier === 'silver'
            ? 'Silver'
            : rawTier === 'bronze'
              ? 'Bronze'
              : 'Standard';
      const tEntry = tierMap.get(tierLabel) || { count: 0, priceSum: 0, viewsSum: 0 };
      tEntry.count++;
      tEntry.priceSum += price;
      tEntry.viewsSum += views;
      tierMap.set(tierLabel, tEntry);

      // Seller stats
      const sid = String(p.sellerId || 'unknown');
      const sEntry = sellerMap.get(sid) || {
        sellerId: sid,
        sellerName: String(p.sellerName || 'Seller'),
        activeCount: 0,
        soldCount: 0,
        inventoryValue: 0,
        totalViews: 0,
      };
      sEntry.activeCount++;
      sEntry.inventoryValue += price;
      sEntry.totalViews += views;
      sellerMap.set(sid, sEntry);

      // Velocity / Heat Score (higher = more likely to sell soon)
      const freshnessBoost = daysListed <= 7 ? 12 : daysListed <= 14 ? 6 : 0;
      const watchBoost = Number(p.watchCount || 0) * 8;
      const offerBoost = pendingBids.length * 25;
      const velocityScore = Math.round(views * 2 + uniqueViews * 3 + offerBoost + watchBoost + freshnessBoost);

      let suggestion = 'Performing well';
      if (pendingBids.length > 0) {
        suggestion = `Review ${pendingBids.length} open offer${pendingBids.length > 1 ? 's' : ''} (top $${highestOffer.toFixed(0)})`;
      } else if (daysListed >= 14 && views >= 5) {
        suggestion = 'High views, 0 offers — try 10–15% price drop or enable Offers';
      } else if (daysListed >= 21 && views < 3) {
        suggestion = 'Low visibility — refresh title keywords or add to Bronze/Silver/Gold bundle';
      } else if (!Array.isArray(p.imageUrls) || p.imageUrls.length < 2) {
        suggestion = 'Add back/extra photo to boost buyer confidence';
      }

      let recommendedPrice: number | null = null;
      let recommendedTier: 'bronze' | 'silver' | 'gold' | null = null;

      if (isCard && rawTier === 'standard') {
        if (price > 0 && price <= 10) recommendedTier = 'bronze';
        else if (price > 10 && price <= 20) recommendedTier = 'silver';
        else if (price > 20 && price <= 40) recommendedTier = 'gold';
      }

      if (daysListed >= 14 && pendingBids.length === 0 && price >= 2) {
        // Max -10% deduction
        recommendedPrice = Math.max(1, Math.round(price * 0.9 * 100) / 100);
      } else if (velocityScore >= 40 && views >= 15 && pendingBids.length === 0 && price >= 5) {
        // High demand: gentle +15% increase (well within +50% cap)
        recommendedPrice = Math.round(price * 1.15 * 100) / 100;
      }

      scoredListings.push({
        id: p.id,
        title: String(p.title || 'Untitled'),
        category: isCard ? 'Cards' : 'Shoes',
        price,
        views,
        uniqueViews,
        pendingOffers: pendingBids.length,
        highestOffer,
        daysListed,
        tier: rawTier === 'standard' ? null : tierLabel,
        velocityScore,
        suggestion,
        recommendedPrice,
        recommendedTier,
      });
    }

    // Sold items + days-to-sell
    let soldGmvFromProducts = 0;
    let soldLast30dCount = 0;
    let soldLast30dGmv = 0;
    const daysToSellSamples: number[] = [];

    for (const p of soldProducts) {
      const price = Number(p.price || 0);
      soldGmvFromProducts += price;
      const createdMs = toMs(p.createdAt);
      const soldMs = toMs(p.soldAt) || toMs(p.updatedAt);
      if (soldMs >= thirtyDaysAgoMs) {
        soldLast30dCount++;
        soldLast30dGmv += price;
      }
      if (createdMs > 0 && soldMs >= createdMs) {
        daysToSellSamples.push((soldMs - createdMs) / dayMs);
      }

      const bIdx = bandDefs.findIndex((b) => price >= b.min && price < b.max);
      if (bIdx >= 0) {
        bandStats[bIdx].soldCount++;
      }

      const sid = String(p.sellerId || 'unknown');
      const sEntry = sellerMap.get(sid) || {
        sellerId: sid,
        sellerName: String(p.sellerName || 'Seller'),
        activeCount: 0,
        soldCount: 0,
        inventoryValue: 0,
        totalViews: 0,
      };
      sEntry.soldCount++;
      sellerMap.set(sid, sEntry);
    }

    // Orders GMV (use higher of orders total or sold products so manual mark-sold items count too)
    let orderGmv = 0;
    let completedOrders = 0;
    for (const doc of ordersSnap.docs) {
      const o = doc.data() || {};
      if (o.status === 'cancelled' || o.status === 'refunded') continue;
      orderGmv += Number(o.totalAmount || o.total || 0);
      completedOrders++;
    }

    const realizedGmv = Math.max(orderGmv, soldGmvFromProducts);
    const totalCompleted = Math.max(completedOrders, soldProducts.length);
    const avgOrderValue = totalCompleted > 0 ? realizedGmv / totalCompleted : 0;
    const sellThroughRatePct =
      activeProducts.length + soldProducts.length > 0
        ? Math.round((soldProducts.length / (activeProducts.length + soldProducts.length)) * 1000) / 10
        : 0;

    // Active chat deals
    let activeChatDeals = 0;
    let activeChatDealsValue = 0;
    for (const doc of convSnap.docs) {
      const deal = doc.data()?.deal;
      if (deal && deal.step && deal.step !== 'completed') {
        activeChatDeals++;
        activeChatDealsValue += Number(deal.agreedPrice || 0);
      }
    }

    // WTB Demand + live match count
    let openWtbCount = 0;
    let openWtbBudget = 0;
    const wtbDemand: WtbDemandRow[] = [];

    for (const doc of wtbSnap.docs) {
      const w = doc.data() || {};
      if (w.status === 'fulfilled' || w.status === 'closed' || w.status === 'deleted') continue;
      const title = String(w.title || w.query || 'Wanted Item');
      const maxPrice = Number(w.maxPrice || w.budget || 0);
      openWtbCount++;
      openWtbBudget += maxPrice;

      const words = title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      const matchingLiveCount = words.length
        ? activeProducts.filter((p) => {
            const hay = `${p.title || ''} ${p.brand || ''} ${p.player || ''}`.toLowerCase();
            return words.slice(0, 2).every((tok) => hay.includes(tok));
          }).length
        : 0;

      wtbDemand.push({
        id: doc.id,
        title,
        maxPrice,
        category: String(w.category || 'General'),
        matchingLiveCount,
      });
    }

    // Predictive 30-day GMV model (historical velocity + open pipeline + inventory baseline)
    const pipelineExpected = pendingOffersValue * 0.45 + activeChatDealsValue * 0.75;
    const baseRunRate = soldLast30dGmv > 0 ? soldLast30dGmv : activeInventoryValue * 0.08;
    const projected30dExpected = Math.round(baseRunRate + pipelineExpected);
    const projected30dConservative = Math.round(projected30dExpected * 0.7);
    const projected30dOptimistic = Math.round(projected30dExpected * 1.45 + openWtbBudget * 0.15);

    const activeLen = Math.max(1, activeProducts.length);
    const multiPhotoPct = Math.round((multiPhotoCount / activeLen) * 100);
    const freshListingsPct = Math.round((freshCount / activeLen) * 100);
    const pricedCleanlyPct = Math.round((pricedCleanCount / activeLen) * 100);
    const describedWellPct = Math.round((describedCount / activeLen) * 100);
    const inventoryHealthScore = Math.round(
      multiPhotoPct * 0.35 + freshListingsPct * 0.25 + pricedCleanlyPct * 0.2 + describedWellPct * 0.2
    );

    const avgDaysToSell =
      daysToSellSamples.length > 0
        ? Math.round((daysToSellSamples.reduce((a, b) => a + b, 0) / daysToSellSamples.length) * 10) / 10
        : null;

    const hotListings = [...scoredListings]
      .sort((a, b) => b.velocityScore - a.velocityScore || b.views - a.views)
      .slice(0, 8);

    const staleOpportunities = [...scoredListings]
      .filter((l) => (l.daysListed >= 14 && l.pendingOffers === 0) || (l.views >= 5 && l.pendingOffers === 0))
      .sort((a, b) => b.daysListed - a.daysListed || b.views - a.views)
      .slice(0, 8);

    const priceBands: PriceBandMetric[] = bandStats.map((b) => ({
      band: b.band,
      activeCount: b.activeCount,
      soldCount: b.soldCount,
      avgViews: b.activeCount > 0 ? Math.round((b.viewsSum / b.activeCount) * 10) / 10 : 0,
      totalValue: Math.round(b.totalValue),
    }));

    const tierOrder = ['Gold', 'Silver', 'Bronze', 'Standard'];
    const tierPerformance: TierPerformanceRow[] = tierOrder
      .map((tier) => {
        const entry = tierMap.get(tier);
        if (!entry || entry.count === 0) return null;
        return {
          tier,
          count: entry.count,
          avgPrice: Math.round((entry.priceSum / entry.count) * 100) / 100,
          avgViews: Math.round((entry.viewsSum / entry.count) * 10) / 10,
          totalValue: Math.round(entry.priceSum),
        };
      })
      .filter((r): r is TierPerformanceRow => Boolean(r));

    const topSellers = Array.from(sellerMap.values())
      .sort((a, b) => b.inventoryValue - a.inventoryValue || b.totalViews - a.totalViews)
      .slice(0, 8);

    const sourceCounts = new Map<string, number>();
    const recentVisitors: RecentVisitorRow[] = (visitorsSnap.docs || []).map((doc: any) => {
      const v = doc.data() || {};
      const pages: VisitorPageHit[] = Array.isArray(v.pages)
        ? v.pages.slice(-10).map((p: any) => ({
            path: String(p.path || '/'),
            at: String(p.at || ''),
            durationSec: Number(p.durationSec || 0),
          }))
        : [];
      const searches: VisitorSearchHit[] = Array.isArray(v.searches)
        ? v.searches.slice(-10).map((s: any) => ({
            query: String(s.query || ''),
            at: String(s.at || ''),
          }))
        : [];
      const sourceCategory = String(v.sourceCategory || 'Direct');
      sourceCounts.set(sourceCategory, (sourceCounts.get(sourceCategory) || 0) + 1);
      return {
        visitorId: doc.id,
        userLabel: String(v.userLabel || 'Guest'),
        isAuthenticated: Boolean(v.isAuthenticated),
        device: String(v.device || 'Desktop'),
        sourceCategory,
        sourceDetail: String(v.sourceDetail || 'Direct'),
        lastSeenAt: String(v.lastSeenAt || ''),
        pages,
        searches,
        totalDurationSec: pages.reduce((sum, p) => sum + (p.durationSec || 0), 0),
      };
    });

    const sourceBreakdown: SourceBreakdownRow[] = Array.from(sourceCounts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    return {
      success: true,
      data: {
        generatedAt: new Date().toISOString(),
        kpis: {
          activeListings: activeProducts.length,
          activeCards,
          activeShoes,
          soldListings: soldProducts.length,
          activeInventoryValue: Math.round(activeInventoryValue),
          realizedGmv: Math.round(realizedGmv),
          sellThroughRatePct,
          avgOrderValue: Math.round(avgOrderValue * 100) / 100,
          totalViews,
          totalUniqueViews,
          avgViewsPerListing:
            activeProducts.length > 0 ? Math.round((totalViews / activeProducts.length) * 10) / 10 : 0,
          pendingOffersCount,
          pendingOffersValue: Math.round(pendingOffersValue),
          activeChatDeals,
          activeChatDealsValue: Math.round(activeChatDealsValue),
          openWtbCount,
          openWtbBudget: Math.round(openWtbBudget),
          totalUsers: usersCountSnap.data().count || 0,
        },
        forecast: {
          avgDaysToSell,
          soldLast30dCount,
          soldLast30dGmv: Math.round(soldLast30dGmv),
          projected30dConservative,
          projected30dExpected,
          projected30dOptimistic,
          inventoryHealthScore,
          healthBreakdown: {
            multiPhotoPct,
            freshListingsPct,
            pricedCleanlyPct,
            describedWellPct,
          },
        },
        funnel: {
          totalViews,
          uniqueViewers: totalUniqueViews,
          offersAndDeals: pendingOffersCount + activeChatDeals,
          completedSales: totalCompleted,
        },
        priceBands,
        tierPerformance,
        hotListings,
        staleOpportunities,
        wtbDemand: wtbDemand.sort((a, b) => a.matchingLiveCount - b.matchingLiveCount || b.maxPrice - a.maxPrice).slice(0, 10),
        topSellers,
        recentVisitors,
        sourceBreakdown,
      },
    };
  } catch (err: any) {
    console.error('Intelligence Matrix failed:', err);
    return { success: false, error: err?.message || 'Failed to compute Intelligence Matrix.' };
  }
}

export type OpportunityQuickAction =
  | { type: 'adjust_price'; newPrice: number }
  | { type: 'set_tier'; tier: 'bronze' | 'silver' | 'gold' }
  | { type: 'update_title'; newTitle: string };

/**
 * Admin-only 1-click opportunity update with strict price guardrails:
 * - Max deduction: -10% per update
 * - Max increase: +50% per update
 */
export async function applyOpportunityAction(
  idToken: string,
  productId: string,
  action: OpportunityQuickAction
): Promise<{ success: boolean; error?: string; newPrice?: number; tier?: string }> {
  try {
    await requireAdminAction(idToken);

    const ref = firestoreDb.collection('products').doc(productId);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: 'Listing not found.' };

    const data = snap.data() || {};
    const currentPrice = Number(data.price || 0);

    if (action.type === 'adjust_price') {
      const nextPrice = Math.round(Number(action.newPrice) * 100) / 100;
      if (!Number.isFinite(nextPrice) || nextPrice < 1) {
        return { success: false, error: 'Price must be at least $1.' };
      }
      const minAllowed = Math.floor(currentPrice * 0.9 * 100) / 100; // max -10% deduction
      const maxAllowed = Math.ceil(currentPrice * 1.5 * 100) / 100;  // max +50% increase
      if (currentPrice > 0 && nextPrice < minAllowed) {
        return { success: false, error: `Max deduction is 10% (minimum $${minAllowed.toFixed(2)}).` };
      }
      if (currentPrice > 0 && nextPrice > maxAllowed) {
        return { success: false, error: `Max increase is 50% (maximum $${maxAllowed.toFixed(2)}).` };
      }

      const update: Record<string, any> = {
        price: nextPrice,
        updatedAt: new Date(),
      };
      if (nextPrice < currentPrice) {
        update.oldPrice = currentPrice;
      }
      await ref.update(update);
      revalidatePath('/');
      revalidatePath('/cards');
      revalidatePath('/shoes');
      revalidatePath(`/product/${productId}`);
      return { success: true, newPrice: nextPrice };
    }

    if (action.type === 'set_tier') {
      if (!['bronze', 'silver', 'gold'].includes(action.tier)) {
        return { success: false, error: 'Invalid tier.' };
      }
      await ref.update({
        multiCardTier: action.tier,
        multibuyEnabled: true,
        updatedAt: new Date(),
      });
      revalidatePath('/');
      revalidatePath('/cards');
      revalidatePath('/multibuy');
      revalidatePath(`/product/${productId}`);
      return { success: true, tier: action.tier };
    }

    if (action.type === 'update_title') {
      const cleanTitle = String(action.newTitle || '').trim();
      if (cleanTitle.length < 3 || cleanTitle.length > 200) {
        return { success: false, error: 'Title must be between 3 and 200 characters.' };
      }
      await ref.update({
        title: cleanTitle,
        title_lowercase: cleanTitle.toLowerCase(),
        updatedAt: new Date(),
      });
      revalidatePath('/');
      revalidatePath('/cards');
      revalidatePath('/shoes');
      revalidatePath(`/product/${productId}`);
      return { success: true };
    }

    return { success: false, error: 'Unsupported action.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to apply update.' };
  }
}
