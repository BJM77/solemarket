import 'server-only';
import { firestoreDb as db, admin } from '@/lib/firebase/admin';
import { planPriceDropAlerts, priceDropText, type ListingWatch, type WatchedProduct } from '@/lib/wants/watch';
import { tryRateLimit } from '@/lib/rate-limiter';
import { getProductUrl } from '@/lib/utils/url';

const FieldValue = admin.firestore.FieldValue;
const STATE = () => db.collection('system_state').doc('watch_alerts');
const WATCHES = 'listing_watches';
const LEASE_MS = 3 * 60_000;
const OVERLAP_MS = 60_000;
const SCAN_LIMIT = 300;
/** Full check of every watch at most this often (catches price changes that didn't bump updatedAt). */
const SWEEP_EVERY_MS = 6 * 3_600_000;
const SWEEP_LIMIT = 2000;
export const DAILY_PRICE_ALERTS_PER_USER = 20;

const toMs = (v: any): number | null => (v?.toMillis ? v.toMillis() : v instanceof Date ? v.getTime() : typeof v === 'number' ? v : null);

/**
 * Price-drop alerts for watched listings. Checks listings changed since the last run (plus a full
 * sweep every 6 hours), writes an in-app notification for each drop, sends a free web push to
 * devices the buyer already turned notifications on for, and moves each watch's baseline price.
 * Safe to call often: a Firestore lease stops overlapping runs and `minIntervalMs` throttles.
 */
export async function runWatchAlerts(opts: { minIntervalMs?: number } = {}) {
    const minIntervalMs = opts.minIntervalMs ?? 10_000;
    const now = Date.now();
    const state = await db.runTransaction(async (tx: any) => {
        const snap = await tx.get(STATE());
        const d = snap.exists ? snap.data() : {};
        if ((d.leaseUntil || 0) > now) return null;
        if (toMs(d.lastRunAt) && now - toMs(d.lastRunAt)! < minIntervalMs) return null;
        tx.set(STATE(), { leaseUntil: now + LEASE_MS }, { merge: true });
        return d;
    });
    if (!state) return { skipped: true as const };

    try {
        const cursorMs = toMs(state.cursor) ?? now - 15 * 60_000;
        const sweep = !toMs(state.lastSweepAt) || now - toMs(state.lastSweepAt)! >= SWEEP_EVERY_MS;
        let nextCursor = now;
        let watches: ListingWatch[] = [];
        const products = new Map<string, WatchedProduct>();

        if (sweep) {
            const snap = await db.collection(WATCHES).limit(SWEEP_LIMIT).get();
            watches = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
        } else {
            const since = new Date(cursorMs - OVERLAP_MS);
            const changed = await db.collection('products').where('updatedAt', '>', since).orderBy('updatedAt').limit(SCAN_LIMIT).get();
            if (changed.size >= SCAN_LIMIT) {
                const last = toMs(changed.docs[changed.docs.length - 1].get('updatedAt'));
                if (last) nextCursor = Math.min(nextCursor, last + OVERLAP_MS);
            }
            changed.docs.forEach((d: any) => products.set(d.id, { id: d.id, ...d.data() }));
            const ids = [...products.keys()];
            for (let i = 0; i < ids.length; i += 30) {
                const s = await db.collection(WATCHES).where('productId', 'in', ids.slice(i, i + 30)).get();
                s.docs.forEach((d: any) => watches.push({ id: d.id, ...d.data() }));
            }
        }

        const missing = [...new Set(watches.map((w) => String(w.productId)).filter((id) => id && !products.has(id)))];
        for (let i = 0; i < missing.length; i += 100) {
            const docs = await db.getAll(...missing.slice(i, i + 100).map((id) => db.collection('products').doc(id)));
            docs.forEach((d: any) => d.exists && products.set(d.id, { id: d.id, ...d.data() }));
        }

        const { alerts, priceUpdates } = planPriceDropAlerts(watches, products);
        const alerted = new Set<string>();
        let notifications = 0, pushes = 0;
        for (const a of alerts) {
            const rl = await tryRateLimit(a.userId, 'watch-price-alert', DAILY_PRICE_ALERTS_PER_USER, 86_400);
            if (rl && !rl.success) continue;
            const p: any = products.get(a.productId) || {};
            const text = priceDropText(a, p.title);
            const link = getProductUrl({ ...p, id: a.productId, title: String(p.title || '') });
            const batch = db.batch();
            batch.set(db.collection('notifications').doc(), {
                recipientId: a.userId,
                type: 'wishlist_alert',
                kind: 'watch_price_drop',
                title: text.title,
                message: text.message,
                link,
                productIds: [a.productId],
                watchId: a.watchId,
                read: false,
                createdAt: FieldValue.serverTimestamp(),
            });
            batch.set(db.collection(WATCHES).doc(a.watchId), { lastPrice: a.toPrice, lastAlertAt: FieldValue.serverTimestamp() }, { merge: true });
            await batch.commit();
            alerted.add(a.watchId);
            notifications++;
            try {
                const { sendPushToUser } = await import('@/lib/notifications/push-server');
                const r = await sendPushToUser(a.userId, { title: text.title, body: text.message, url: link, tag: `watch-${a.productId}` });
                if (r.sent) pushes++;
            } catch { /* push is best effort */ }
        }
        // Baselines for rises / paused watches (alerted ones were written above).
        const rest = priceUpdates.filter((u) => !alerted.has(u.watchId) && !alerts.some((a) => a.watchId === u.watchId));
        for (let i = 0; i < rest.length; i += 400) {
            const b = db.batch();
            rest.slice(i, i + 400).forEach((u) => b.set(db.collection(WATCHES).doc(u.watchId), { lastPrice: u.lastPrice }, { merge: true }));
            await b.commit();
        }

        const update: Record<string, any> = { cursor: admin.firestore.Timestamp.fromMillis(nextCursor), lastRunAt: admin.firestore.Timestamp.fromMillis(now), leaseUntil: 0, lastStats: { watches: watches.length, notifications, pushes, sweep } };
        if (sweep) {
            update.lastSweepAt = admin.firestore.Timestamp.fromMillis(now);
            // A sweep checked everything, so the cursor can jump to now.
            update.cursor = admin.firestore.Timestamp.fromMillis(now);
        }
        await STATE().set(update, { merge: true });
        return { skipped: false as const, watches: watches.length, notifications, pushes, sweep };
    } catch (e) {
        await STATE().set({ leaseUntil: 0 }, { merge: true }).catch(() => {});
        throw e;
    }
}
