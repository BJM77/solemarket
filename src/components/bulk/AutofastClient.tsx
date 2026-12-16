'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Ruler } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';
import AutoCardCapture, { type PairOriginals } from '@/components/autocard/AutoCardCapture';
import ScannerErrorBoundary from '@/components/autocard/ScannerErrorBoundary';
import { TaskQueue, type TaskState } from '@/lib/bulk/queue';
import { createCardDraft } from '@/lib/bulk/process-card';
import { createCollectionItemFromCapture } from '@/lib/collection/capture';
import {
  clearPendingAutofastJobs,
  listPendingAutofastJobs,
  loadSessionDraftIds,
  removePendingAutofastJob,
  savePendingAutofastJob,
  saveSessionDraftIds,
  type PendingAutofastJob,
} from '@/lib/bulk/autofast-persist';
import DraftReviewGrid from './DraftReviewGrid';

const CenteringTool = dynamic(() => import('@/components/autocard/CenteringTool'), { ssr: false });

type Result = { draftId?: string; itemId?: string; identified: boolean; title: string };
export type AutofastDest = 'listing' | 'collection';
let seq = 0;

/** Autofast: AutoCard scans front + back, then saves a draft in the background and resets for the next card. */
export default function AutofastClient({ initialDest = 'listing' }: { initialDest?: AutofastDest }) {
  const { user } = useUser();
  const router = useRouter();
  // Where each scanned card is saved. Listing (draft) stays the default.
  const [dest, setDest] = useState<AutofastDest>(initialDest);
  const [states, setStates] = useState<Record<string, TaskState<Result>>>({});
  const [reviewing, setReviewing] = useState(false);
  const [lastFrontUrl, setLastFrontUrl] = useState<string | null>(null);
  const [showCentering, setShowCentering] = useState(false);
  const [recoveredJobs, setRecoveredJobs] = useState<PendingAutofastJob[]>([]);
  const [persistedDraftIds, setPersistedDraftIds] = useState<string[]>([]);
  const jobs = useRef(new Map<string, { front: Blob; back: Blob; originals?: PairOriginals; dest: AutofastDest }>());
  const queueRef = useRef<TaskQueue<Result> | null>(null);
  if (!queueRef.current) queueRef.current = new TaskQueue<Result>({ concurrency: 3, retries: 2, onUpdate: (s) => setStates((c) => ({ ...c, [s.id]: s })) });

  useEffect(() => {
    setPersistedDraftIds(loadSessionDraftIds());
    let live = true;
    void listPendingAutofastJobs().then((items) => {
      if (live && items.length > 0) setRecoveredJobs(items);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    return () => {
      if (lastFrontUrl) URL.revokeObjectURL(lastFrontUrl);
    };
  }, [lastFrontUrl]);

  const run = useCallback((id: string) => {
    const j = jobs.current.get(id);
    if (j && user) {
      queueRef.current!.add(id, async () => {
        const res: Result = j.dest === 'collection'
          ? await createCollectionItemFromCapture(user.uid, j.front, j.back, j.originals)
          : await createCardDraft(user.uid, j.front, j.back, {}, j.originals);
        await removePendingAutofastJob(id);
        if (res.draftId) {
          const savedDraftId = res.draftId;
          setPersistedDraftIds((prev) => {
            const next = prev.includes(savedDraftId) ? prev : [...prev, savedDraftId];
            saveSessionDraftIds(next);
            return next;
          });
        }
        return res;
      });
    }
  }, [user]);

  const onPair = useCallback((front: Blob, back: Blob, originals?: PairOriginals) => {
    if (!user) { router.push(`/sign-in?redirect=${encodeURIComponent(dest === 'collection' ? '/sell/autofast?dest=collection' : '/sell/autofast')}`); return; }
    const id = `a_${Date.now()}_${++seq}`;
    jobs.current.set(id, { front, back, originals, dest });
    void savePendingAutofastJob({ id, front, back, dest, createdAt: Date.now() });
    setLastFrontUrl(URL.createObjectURL(front));
    run(id);
  }, [user, router, run, dest]);

  const resumeRecoveredJobs = useCallback(() => {
    if (!user || recoveredJobs.length === 0) return;
    const batch = [...recoveredJobs];
    setRecoveredJobs([]);
    batch.forEach((item) => {
      jobs.current.set(item.id, { front: item.front, back: item.back, dest: item.dest });
      run(item.id);
    });
  }, [user, recoveredJobs, run]);

  const discardRecoveredJobs = useCallback(() => {
    setRecoveredJobs([]);
    void clearPendingAutofastJobs();
  }, []);

  const list = Object.values(states);
  const c = useMemo(() => ({
    done: list.filter((s) => s.status === 'done').length,
    error: list.filter((s) => s.status === 'error').length,
    busy: list.filter((s) => s.status === 'queued' || s.status === 'running').length,
  }), [list]);

  // Warn before accidental tab close while background uploads / AI drafts are still running.
  useEffect(() => {
    if (c.busy === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [c.busy]);

  const draftIds = useMemo(() => {
    const liveIds = list.map((s) => s.result?.draftId).filter((x): x is string => !!x);
    return Array.from(new Set([...persistedDraftIds, ...liveIds]));
  }, [list, persistedDraftIds]);
  const collectionSaved = list.filter((s) => s.result?.itemId).length;

  if (reviewing) return (
    <div className="space-y-3">
      <Button variant="outline" onClick={() => setReviewing(false)}>← Back to scanning</Button>
      <ScannerErrorBoundary label="review" note="Your drafts are saved. Go back to scanning, or restart the review.">
        <DraftReviewGrid ids={draftIds} />
      </ScannerErrorBoundary>
    </div>
  );

  return (
    <div className="space-y-3">
      {recoveredJobs.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2" data-testid="autofast-recovery-banner">
          <span className="font-semibold text-amber-950">
            Recovered {recoveredJobs.length} unsaved card scan{recoveredJobs.length === 1 ? '' : 's'} from an interrupted session.
          </span>
          <div className="flex items-center gap-1.5">
            <Button size="sm" className="h-7 text-xs font-bold text-slate-900" onClick={resumeRecoveredJobs} disabled={!user}>
              Upload now
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={discardRecoveredJobs}>
              Discard
            </Button>
          </div>
        </div>
      )}
      {showCentering && lastFrontUrl && (
        <CenteringTool
          imageUrl={lastFrontUrl}
          cardTitle="Last scanned card"
          onClose={() => setShowCentering(false)}
        />
      )}
      <ScannerErrorBoundary label="scanner" note={c.done || c.busy ? 'Cards you already scanned are still saving in the background.' : undefined}>
        <AutoCardCapture
          rapid
          onPair={onPair}
          dest={dest}
          onDestChange={setDest}
          topBarActions={
            <>
              <span className="text-xs font-semibold text-muted-foreground px-1" data-testid="autofast-status" data-cards={list.length}>
                {Math.max(c.done, draftIds.length)} saved{c.busy ? ` · ${c.busy}…` : ''}{c.error ? ` · ${c.error} err` : ''}
              </span>
              {c.error > 0 && (
                <Button variant="outline" size="sm" onClick={() => list.filter((s) => s.status === 'error').forEach((s) => run(s.id))}>
                  Retry
                </Button>
              )}
              {lastFrontUrl && (
                <Button variant="outline" size="sm" onClick={() => setShowCentering((v) => !v)} data-testid="autofast-centering-toggle">
                  <Ruler className="h-3.5 w-3.5 mr-1" />
                  {showCentering ? 'Hide' : 'Centering'}
                </Button>
              )}
              {collectionSaved > 0 && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/collection">Collection ({collectionSaved})</Link>
                </Button>
              )}
              {(draftIds.length > 0 || dest === 'listing') && (
                <Button size="sm" className="text-slate-900 font-semibold" onClick={() => setReviewing(true)}>
                  Review{draftIds.length > 0 ? ` (${draftIds.length})` : ''}
                </Button>
              )}
            </>
          }
        />
      </ScannerErrorBoundary>
    </div>
  );
}
