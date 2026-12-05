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
  const jobs = useRef(new Map<string, { front: Blob; back: Blob; originals?: PairOriginals; dest: AutofastDest }>());
  const queueRef = useRef<TaskQueue<Result> | null>(null);
  if (!queueRef.current) queueRef.current = new TaskQueue<Result>({ concurrency: 3, retries: 1, onUpdate: (s) => setStates((c) => ({ ...c, [s.id]: s })) });

  useEffect(() => {
    return () => {
      if (lastFrontUrl) URL.revokeObjectURL(lastFrontUrl);
    };
  }, [lastFrontUrl]);

  const run = useCallback((id: string) => {
    const j = jobs.current.get(id);
    if (j && user) queueRef.current!.add(id, () => j.dest === 'collection'
      ? createCollectionItemFromCapture(user.uid, j.front, j.back, j.originals)
      : createCardDraft(user.uid, j.front, j.back, {}, j.originals));
  }, [user]);

  const onPair = useCallback((front: Blob, back: Blob, originals?: PairOriginals) => {
    if (!user) { router.push(`/sign-in?redirect=${encodeURIComponent(dest === 'collection' ? '/sell/autofast?dest=collection' : '/sell/autofast')}`); return; }
    const id = `a${++seq}`;
    jobs.current.set(id, { front, back, originals, dest });
    setLastFrontUrl(URL.createObjectURL(front));
    run(id);
  }, [user, router, run, dest]);

  const list = Object.values(states);
  const c = useMemo(() => ({
    done: list.filter((s) => s.status === 'done').length,
    error: list.filter((s) => s.status === 'error').length,
    busy: list.filter((s) => s.status === 'queued' || s.status === 'running').length,
  }), [list]);
  const draftIds = list.map((s) => s.result?.draftId).filter((x): x is string => !!x);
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
      <div className="sticky top-0 z-10 rounded-xl border border-border bg-white p-3 flex flex-wrap items-center gap-2" data-testid="autofast-status" data-cards={list.length}>
        <div className="flex items-center gap-1 rounded-lg border border-border p-0.5 text-xs" role="radiogroup" aria-label="Save to" data-testid="autofast-dest">
          <span className="px-1.5 text-muted-foreground">Save to:</span>
          {(['listing', 'collection'] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={dest === d} data-dest={d}
              onClick={() => setDest(d)}
              className={`rounded-md px-2 py-1 font-semibold ${dest === d ? 'bg-primary text-slate-900' : 'text-muted-foreground hover:bg-muted'}`}>
              {d === 'listing' ? 'Listing' : 'Collection'}
            </button>
          ))}
        </div>
        <span className="text-sm font-semibold mr-auto">{c.done} saved{c.busy ? ` · ${c.busy} processing` : ''}{c.error ? ` · ${c.error} failed` : ''}</span>
        {c.error > 0 && <Button variant="outline" size="sm" onClick={() => list.filter((s) => s.status === 'error').forEach((s) => run(s.id))}>Retry failed</Button>}
        {lastFrontUrl && (
          <Button variant="outline" size="sm" onClick={() => setShowCentering((v) => !v)} data-testid="autofast-centering-toggle">
            <Ruler className="h-3.5 w-3.5 mr-1" />
            {showCentering ? 'Hide centering' : 'Check centering'}
          </Button>
        )}
        {collectionSaved > 0 && <Button asChild variant="outline" size="sm"><Link href="/collection">My Collection ({collectionSaved})</Link></Button>}
        {(draftIds.length > 0 || dest === 'listing') && <Button size="sm" className="text-slate-900 font-semibold" onClick={() => setReviewing(true)}>Review drafts</Button>}
      </div>
      {showCentering && lastFrontUrl && (
        <CenteringTool
          imageUrl={lastFrontUrl}
          cardTitle="Last scanned card"
          onClose={() => setShowCentering(false)}
        />
      )}
      <ScannerErrorBoundary label="scanner" note={c.done || c.busy ? 'Cards you already scanned are still saving in the background.' : undefined}>
        <AutoCardCapture rapid onPair={onPair} />
      </ScannerErrorBoundary>
    </div>
  );
}
