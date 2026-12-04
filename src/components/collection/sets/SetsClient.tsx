'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Grid3X3, Loader2, Plus } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { listTrackedSetsAction, trackSetAction, type TrackedSetSummary } from '@/app/actions/collection/sets';
import { setDisplayName, type SetCategory } from '@/lib/collection/sets';
import SetProgressBar from './SetProgressBar';
import TrackSetForm from './TrackSetForm';

type Suggestion = { year: string; setName: string; category: SetCategory; count: number };

export default function SetsClient() {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [sets, setSets] = useState<TrackedSetSummary[] | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => { if (!isUserLoading && !user) router.replace('/sign-in?redirect=/collection/sets'); }, [isUserLoading, user, router]);

  const load = useCallback(async () => {
    const res = await listTrackedSetsAction((await getCurrentUserIdToken()) ?? '');
    if (res.success) { setSets(res.sets); setSuggestions(res.suggestions); setError(null); }
    else { setError(res.error); setSets((cur) => cur ?? []); }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  const tracked = (id: string, note?: string) => {
    setOpen(false);
    if (note) toast({ title: 'Set tracked', description: note });
    router.push(`/collection/sets/${id}`);
  };

  const trackSuggestion = async (s: Suggestion) => {
    setBusy(`s:${s.year}:${s.setName}`);
    try {
      const res = await trackSetAction((await getCurrentUserIdToken()) ?? '', s);
      if (!res.success) { toast({ title: 'Could not track this set', description: res.error, variant: 'destructive' }); return; }
      tracked(res.id);
    } finally { setBusy(null); }
  };

  if (isUserLoading || !user || sets === null) {
    return <div className="py-16 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-6" data-testid="sets-page">
      <Link href="/collection" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />My Collection</Link>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-headline">Set tracker</h1>
          <p className="text-sm text-muted-foreground mt-1">Track the sets you&apos;re building. See what you own, what you&apos;re missing, and which missing cards are for sale on Benched. Private to you.</p>
        </div>
        <Button onClick={() => setOpen(true)} data-testid="track-set-btn"><Plus className="h-4 w-4 mr-1.5" />Track a set</Button>
      </div>

      {error && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert">{error}</div>}

      {suggestions.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2" data-testid="set-suggestions">
          <p className="text-sm font-semibold">Sets in your collection</p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <Button key={`${s.year}:${s.setName}`} size="sm" variant="secondary" onClick={() => trackSuggestion(s)} disabled={!!busy}>
                {busy === `s:${s.year}:${s.setName}` ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Plus className="h-3.5 w-3.5 mr-1" />}
                {setDisplayName(s)} <span className="ml-1 text-muted-foreground">({s.count} cards)</span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {sets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center space-y-4">
          <Grid3X3 className="h-12 w-12 mx-auto text-muted-foreground" />
          <div className="space-y-1">
            <h2 className="text-xl font-bold">No sets tracked yet</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">Pick a set like &quot;2023-24 Panini Prizm&quot;. Your collection cards are ticked off automatically, and missing cards link to listings on Benched.</p>
          </div>
          <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" />Track a set</Button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2" data-testid="sets-list">
          {sets.map((s) => (
            <li key={s.id}>
              <Link href={`/collection/sets/${s.id}`} className="block rounded-2xl border border-border bg-card p-4 space-y-3 hover:border-primary/40 transition-colors" data-testid="set-card">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-bold leading-snug">{setDisplayName(s)}</h2>
                  <Badge variant={s.progress.partial ? 'outline' : 'secondary'} className="text-[10px] shrink-0">{s.progress.partial ? 'Partial checklist' : 'Full checklist'}</Badge>
                </div>
                <SetProgressBar owned={s.progress.owned} total={s.progress.total} />
                <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                  <span><span className="font-semibold text-foreground">{s.progress.owned}/{s.progress.total}</span> owned{s.progress.partial ? ' (cards known so far)' : ` · ${s.progress.pct}%`}</span>
                  {s.progress.forSaleMissing > 0 && <span className="text-primary font-semibold">{s.progress.forSaleMissing} missing card{s.progress.forSaleMissing === 1 ? '' : 's'} for sale on Benched</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Track a set</DialogTitle>
            <DialogDescription>Cards in your collection from this set are ticked off automatically.</DialogDescription>
          </DialogHeader>
          <TrackSetForm onTracked={tracked} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
