import { NextRequest, NextResponse } from 'next/server';
import { firestoreDb } from '@/lib/firebase/admin';
import { memoryRateLimit } from '@/lib/rate-limit-guard';
import { classifyVisitorSource, type VisitorSourceCategory } from '@/lib/analytics/visitor-source';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 4096;
const MAX_PAGES = 10;
const MAX_SEARCHES = 10;

export async function POST(request: NextRequest) {
  try {
    const ip = (request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown')
      .split(',')[0]
      .trim();

    if (!memoryRateLimit(`visitor-track:${ip}`, 120, 60_000)) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }

    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }

    const body = JSON.parse(rawText || '{}');
    const rawVisitorId = String(body.visitorId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!rawVisitorId) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const path = typeof body.path === 'string' ? body.path.slice(0, 200) : '';
    const durationSec = Math.max(0, Math.min(3600, Math.round(Number(body.durationSec || 0))));
    const searchQuery = typeof body.searchQuery === 'string' ? body.searchQuery.trim().slice(0, 120) : '';
    const userLabel = typeof body.userLabel === 'string' ? body.userLabel.trim().slice(0, 80) : '';
    const isAuthenticated = Boolean(body.isAuthenticated);
    const device = body.device === 'Mobile' ? 'Mobile' : 'Desktop';

    const ua = request.headers.get('user-agent') || '';
    const classified = classifyVisitorSource({
      referrer: typeof body.referrer === 'string' ? body.referrer.slice(0, 300) : null,
      utmSource: typeof body.utmSource === 'string' ? body.utmSource.slice(0, 80) : null,
      fbclid: typeof body.fbclid === 'string' ? body.fbclid.slice(0, 40) : null,
      gclid: typeof body.gclid === 'string' ? body.gclid.slice(0, 40) : null,
      userAgent: ua,
    });

    const docRef = firestoreDb.collection('analytics_visitors').doc(rawVisitorId);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    await firestoreDb.runTransaction(async (tx: any) => {
      const snap = await tx.get(docRef);
      const prev = snap.exists ? snap.data() || {} : {};

      const pages: { path: string; at: string; durationSec: number }[] = Array.isArray(prev.pages)
        ? [...prev.pages]
        : [];

      if (path) {
        const last = pages[pages.length - 1];
        if (last && last.path === path) {
          // Update duration on the same page
          last.durationSec = Math.max(last.durationSec || 0, durationSec);
        } else {
          pages.push({ path, at: nowIso, durationSec });
        }
      }
      const trimmedPages = pages.slice(-MAX_PAGES);

      const searches: { query: string; at: string }[] = Array.isArray(prev.searches)
        ? [...prev.searches]
        : [];
      if (searchQuery) {
        const lastSearch = searches[searches.length - 1];
        if (!lastSearch || lastSearch.query.toLowerCase() !== searchQuery.toLowerCase()) {
          searches.push({ query: searchQuery, at: nowIso });
        }
      }
      const trimmedSearches = searches.slice(-MAX_SEARCHES);

      // Keep the first non-Direct source for this visitor if already classified
      const keepPrevSource =
        prev.sourceCategory &&
        prev.sourceCategory !== 'Direct' &&
        classified.category === 'Direct';

      const sourceCategory: VisitorSourceCategory = keepPrevSource
        ? prev.sourceCategory
        : classified.category;
      const sourceDetail: string = keepPrevSource ? prev.sourceDetail : classified.detail;

      tx.set(
        docRef,
        {
          visitorId: rawVisitorId,
          userLabel: userLabel || prev.userLabel || 'Guest',
          isAuthenticated: isAuthenticated || Boolean(prev.isAuthenticated),
          device,
          sourceCategory,
          sourceDetail,
          pages: trimmedPages,
          searches: trimmedSearches,
          lastSeenMs: nowMs,
          lastSeenAt: nowIso,
          firstSeenAt: prev.firstSeenAt || nowIso,
        },
        { merge: true }
      );
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
