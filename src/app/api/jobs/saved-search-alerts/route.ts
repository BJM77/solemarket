import { NextResponse } from 'next/server';
import { runSavedSearchAlerts } from '@/lib/jobs/saved-search-alerts';
import { runWatchAlerts } from '@/lib/jobs/watch-alerts';
import { reportError } from '@/lib/monitoring';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Want-list alerts worker: saved searches (new matching listings) and watched listings (price drops). Needs no secret: it only processes newly published listings,
 * is idempotent (per search+listing ledger), returns counts only, and a Firestore lease plus
 * a 30 s minimum interval stop it being run more often than that.
 * Triggered after publishing, and once a day by .github/workflows/saved-search-alerts.yml as a safety net.
 */
async function handle() {
    try {
        const [searches, watches] = await Promise.allSettled([runSavedSearchAlerts(), runWatchAlerts()]);
        if (searches.status === 'rejected') reportError(searches.reason, 'cron', { job: 'saved-search-alerts' });
        if (watches.status === 'rejected') reportError(watches.reason, 'cron', { job: 'watch-alerts' });
        if (searches.status === 'rejected' && watches.status === 'rejected') return NextResponse.json({ ok: false }, { status: 500 });
        const r = searches.status === 'fulfilled' ? searches.value : { skipped: true, failed: true };
        return NextResponse.json({ ok: true, ...r, watches: watches.status === 'fulfilled' ? watches.value : { failed: true } });
    } catch (e) {
        reportError(e, 'cron', { job: 'saved-search-alerts' });
        return NextResponse.json({ ok: false }, { status: 500 });
    }
}
export const POST = handle;
export const GET = handle;
