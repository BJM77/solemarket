'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';
import AutoCardCapture, { type PairOriginals } from '@/components/autocard/AutoCardCapture';
import ScannerErrorBoundary from '@/components/autocard/ScannerErrorBoundary';
import { TaskQueue, type TaskState } from '@/lib/bulk/queue';
import { createCardDraft } from '@/lib/bulk/process-card';
import DraftReviewGrid from './DraftReviewGrid';

type Result = Awaited<ReturnType<typeof createCardDraft>>;
let seq = 0;

/** Autofast: AutoCard scans front + back, then saves a draft in the background and resets for the next card. */
export default function AutofastClient() {
  const { user } = useUser();
  const router = useRouter();
  const [states, setStates] = useState<Record<string, TaskState<Result>>>({});
  const [reviewing, setReviewing] = useState(false);
  const jobs = useRef(new Map<string, { front: Blob; back: Blob; originals?: PairOriginals }>());
  const queueRef = useRef<TaskQueue<Result> | null>(null);
  if (!queueRef.current) queueRef.current = new TaskQueue<Result>({ concurrency: 3, retries: 1, onUpdate: (s) => setStates((c) => ({ ...c, [s.id]: s })) });

  const run = useCallback((id: string) => {
    const j = jobs.current.get(id);
    if (j && user) queueRef.current!.add(id, () => createCardDraft(user.uid, j.front, j.back, {}, j.originals));
  }, [user]);

  const onPair = useCallback((front: Blob, back: Blob, originals?: PairOriginals) => {
    if (!user) { router.push('/sign-in?redirect=/sell/autofast'); return; }
    const id = `a${++seq}`;
    jobs.current.set(id, { front, back, originals });
    run(id);
  }, [user, router, run]);

  const list = Object.values(states);
  const c = useMemo(() => ({
    done: list.filter((s) => s.status === 'done').length,
    error: list.filter((s) => s.status === 'error').length,
    busy: list.filter((s) => s.status === 'queued' || s.status === 'running').length,
  }), [list]);
  const draftIds = list.map((s) => s.result?.draftId).filter((x): x is string => !!x);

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
      <div className="sticky top-0 z-10 rounded-xl border border-border bg-white p-3 flex flex-wrap items-center gap-2" data-testid="autofast-status" data-cards={list.length}>
        <span className="text-sm font-semibold mr-auto">{c.done} saved{c.busy ? ` · ${c.busy} processing` : ''}{c.error ? ` · ${c.error} failed` : ''}</span>
        {c.error > 0 && <Button variant="outline" size="sm" onClick={() => list.filter((s) => s.status === 'error').forEach((s) => run(s.id))}>Retry failed</Button>}
        <Button size="sm" className="text-slate-900 font-semibold" onClick={() => setReviewing(true)}>Review drafts</Button>
      </div>
      <ScannerErrorBoundary label="scanner" note={c.done || c.busy ? 'Cards you already scanned are still saving in the background.' : undefined}>
        <AutoCardCapture rapid onPair={onPair} />
      </ScannerErrorBoundary>
    </div>
  );
}
