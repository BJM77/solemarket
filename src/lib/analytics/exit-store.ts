import 'server-only';
import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { firestoreDb } from '@/lib/firebase/admin';
import {
  dayKey, exitDocId, outboundDocId, windowStartDay,
  buildExitReport, type TrackingEvent, type ExitDailyDoc, type OutboundDailyDoc, type ExitReport,
} from './exit-tracking';

export const EXIT_COLLECTION = 'analytics_exit_daily';
export const OUTBOUND_COLLECTION = 'analytics_outbound_daily';
/** Hard cap on documents read per report so a busy month can't run up reads. */
const MAX_REPORT_DOCS = 3000;

export function shortHash(s: string): string {
  return createHash('sha256').update(s).digest('hex').slice(0, 20);
}

/**
 * Records one event as an increment on a daily aggregate doc (one write per event, bounded
 * doc count per day: one per page / per host+source page). Collections are server-only.
 */
export async function recordTrackingEvent(e: TrackingEvent, nowMs = Date.now()): Promise<void> {
  const day = dayKey(nowMs);
  if (e.type === 'exit') {
    await firestoreDb.collection(EXIT_COLLECTION).doc(exitDocId(day, shortHash(e.path))).set({
      day, path: e.path,
      exits: FieldValue.increment(1),
      totalDurationSec: FieldValue.increment(e.durationSec),
      totalScrollPct: FieldValue.increment(e.maxScrollPct),
      updatedAt: new Date(nowMs),
    }, { merge: true });
    return;
  }
  await firestoreDb.collection(OUTBOUND_COLLECTION).doc(outboundDocId(day, shortHash(e.targetHost + '|' + e.path))).set({
    day, host: e.targetHost, targetPath: e.targetPath, sourcePath: e.path,
    clicks: FieldValue.increment(1),
    updatedAt: new Date(nowMs),
  }, { merge: true });
}

const cache = new Map<number, { at: number; report: ExitReport }>();
const CACHE_MS = 2 * 60_000;

/** Last `days` days (Perth time) of exit pages and outbound clicks. Cached 2 minutes per instance. */
export async function loadExitReport(days: number, nowMs = Date.now()): Promise<ExitReport> {
  const hit = cache.get(days);
  if (hit && nowMs - hit.at < CACHE_MS) return hit.report;
  const start = windowStartDay(nowMs, days);
  const [ex, ob] = await Promise.all([
    firestoreDb.collection(EXIT_COLLECTION).where('day', '>=', start).limit(MAX_REPORT_DOCS).get(),
    firestoreDb.collection(OUTBOUND_COLLECTION).where('day', '>=', start).limit(MAX_REPORT_DOCS).get(),
  ]);
  const report = buildExitReport(
    days,
    ex.docs.map((d: { data: () => unknown }) => d.data() as ExitDailyDoc),
    ob.docs.map((d: { data: () => unknown }) => d.data() as OutboundDailyDoc),
  );
  cache.set(days, { at: nowMs, report });
  return report;
}
