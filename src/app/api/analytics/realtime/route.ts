import { BetaAnalyticsDataClient } from '@google-analytics/data';
import { NextResponse } from 'next/server';
import { authAdmin } from '@/lib/firebase/admin';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { isEnvSuperAdmin } from '@/lib/security/roles';

// Initialize the client with credentials from environment variables
// Use a singleton pattern to avoid re-initializing on every request
let analyticsClient: BetaAnalyticsDataClient | null = null;

function getAnalyticsClient() {
    if (analyticsClient) return analyticsClient;

    const clientEmail = process.env.GA_CLIENT_EMAIL;
    const privateKey = process.env.GA_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!privateKey) return null;

    try {
        let pk = privateKey.trim();
        // Handle literal \n strings that might come from environment variables
        if (pk.includes('\\n')) pk = pk.replace(/\\n/g, '\n');
        // Remove surrounding quotes if they exist
        if (pk.startsWith('"') && pk.endsWith('"')) pk = pk.slice(1, -1).replace(/\\n/g, '\n');
        if (pk.startsWith("'") && pk.endsWith("'")) pk = pk.slice(1, -1).replace(/\\n/g, '\n');

        const clientEmail = process.env.GA_CLIENT_EMAIL;
        if (!clientEmail) return null;

        analyticsClient = new BetaAnalyticsDataClient({
            credentials: {
                client_email: clientEmail.trim(),
                private_key: pk,
            },
        });
        return analyticsClient;
    } catch (error) {
        console.error('Failed to initialize GA client:', error);
        return null;
    }
}

export async function GET(request: Request) {
    // Basic protection: check for a server-to-server API key or auth token header
    const authHeader = request.headers.get('authorization');
    const apiKey = process.env.API_SECRET_KEY;
    
    // Admins only: either the server-to-server key, or a verified admin/superadmin ID token.
    let allowed = !!apiKey && authHeader === `Bearer ${apiKey}`;
    if (!allowed && authHeader?.startsWith('Bearer ')) {
        try {
            const decoded = await authAdmin.verifyIdToken(authHeader.slice(7));
            allowed = decoded.role === 'admin' || decoded.role === 'superadmin' ||
                isEnvSuperAdmin(decoded.uid, decoded.email, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS, decoded.email_verified);
        } catch { allowed = false; }
    }
    if (!allowed) {
         return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const propertyId = process.env.GA_PROPERTY_ID;
    const client = getAnalyticsClient();

    const fallbackActiveVisitors = async () => {
        try {
            const { firestoreDb } = await import('@/lib/firebase/admin');
            const fiveMinAgo = Date.now() - 5 * 60 * 1000;
            const snap = await firestoreDb
                .collection('analytics_visitors')
                .where('lastSeenMs', '>=', fiveMinAgo)
                .count()
                .get();
            return snap.data().count || 0;
        } catch {
            return 0;
        }
    };

    if (!propertyId || !client) {
        const activeUsers = await fallbackActiveVisitors();
        return NextResponse.json({ activeUsers, source: 'first-party' });
    }

    try {
        // Fetch real-time active users
        const [response] = await client.runRealtimeReport({
            property: `properties/${propertyId}`,
            metrics: [
                {
                    name: 'activeUsers',
                },
            ],
        });

        const activeUsers = response.rows?.[0]?.metricValues?.[0]?.value || '0';

        return NextResponse.json({ activeUsers: parseInt(activeUsers, 10), source: 'ga4' });
    } catch (error: any) {
        console.warn('GA4 realtime unavailable, falling back to first-party active visitors:', error?.message);
        const activeUsers = await fallbackActiveVisitors();
        return NextResponse.json({ activeUsers, source: 'first-party' });
    }
}
