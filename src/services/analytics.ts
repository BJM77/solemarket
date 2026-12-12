
import { db } from '@/lib/firebase/config';
import { collection, query, getDocs, orderBy, where } from 'firebase/firestore';
import type { Product } from '@/lib/types';

export async function getSalesAnalytics() {
    const ordersRef = collection(db, 'orders');
    const q = query(ordersRef, orderBy('createdAt', 'asc'));
    const snapshot = await getDocs(q);

    const salesByDate: Record<string, { name: string, sales: number, revenue: number }> = {};

    snapshot.docs.forEach(doc => {
        const data = doc.data();
        const date = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
        const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

        if (!salesByDate[dateStr]) {
            salesByDate[dateStr] = { name: dateStr, sales: 0, revenue: 0 };
        }

        salesByDate[dateStr].sales += 1;
        salesByDate[dateStr].revenue += Number(data.totalAmount || data.amount || 0);
    });

    return Object.values(salesByDate);
}

export async function getCategoryDistribution() {
    const productsRef = collection(db, 'products');
    const q = query(productsRef, where('isDraft', '==', false));
    const snapshot = await getDocs(q);

    const distribution: Record<string, number> = {};

    snapshot.docs.forEach(doc => {
        const data = doc.data();
        const category = data.category || 'Uncategorized';
        distribution[category] = (distribution[category] || 0) + 1;
    });

    return Object.entries(distribution).map(([name, value]) => ({ name, value }));
}

export async function getRealtimeUsers(): Promise<number> {
    try {
        const { getIdTokenLazy } = await import('@/lib/firebase/lazy');
        const token = await getIdTokenLazy().catch(() => null);
        if (!token) return 0;
        const response = await fetch('/api/analytics/realtime', { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) return 0;
        const data = await response.json();
        return data.activeUsers || 0;
    } catch (error) {
        console.error('Failed to fetch realtime users:', error);
        return 0;
    }
}

export interface ExitReportRow { path: string; exits: number; avgTimeSec: number; avgScrollPct: number }
export interface OutboundReportRow { host: string; samplePath: string; clicks: number; topSourcePath: string }
export interface ExitReportData {
    days: number;
    totalExits: number;
    totalOutbound: number;
    exitPages: ExitReportRow[];
    outbound: OutboundReportRow[];
}

/** Exit pages + outbound clicks (admin API, needs the signed-in admin's ID token). Null on failure. */
export async function getExitReport(days: 7 | 30): Promise<ExitReportData | null> {
    try {
        const { getIdTokenLazy } = await import('@/lib/firebase/lazy');
        const token = await getIdTokenLazy().catch(() => null);
        if (!token) return null;
        const response = await fetch('/api/admin/analytics/exits?days=' + days, { headers: { Authorization: 'Bearer ' + token } });
        if (!response.ok) return null;
        return (await response.json()) as ExitReportData;
    } catch (error) {
        console.error('Failed to fetch exit analytics:', error);
        return null;
    }
}
