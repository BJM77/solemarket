'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, ExternalLink, Loader2, Search, Sparkles, Trash2, Upload, Zap } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils/ui';
import {
  draftChecklistWithAIAction, getTrackedSetAction, importPokemonChecklistAction, saveChecklistAction,
  searchPokemonSetsAction, untrackSetAction,
} from '@/app/actions/collection/sets';
import {
  checklistSourceLabel, checklistToText, progressSentence, setDisplayName,
  type ChecklistRow, type PokemonSetLite, type SetProgress, type TrackedSet,
} from '@/lib/collection/sets';
import { money } from '../format';
import SetProgressBar from './SetProgressBar';

type Filter = 'all' | 'owned' | 'missing' | 'for-sale';

export default function SetDetailClient({ id }: { id: string }) {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [set, setSet] = useState<TrackedSet | null>(null);
  const [rows, setRows] = useState<ChecklistRow[]>([]);
  const [progress, setProgress] = useState<SetProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [editor, setEditor] = useState<null | 'paste' | 'pokemon'>(null);
  const [text, setText] = useState('');
  const [textSource, setTextSource] = useState<'import' | 'ai'>('import');
  const [complete, setComplete] = useState(false);
  const [pq, setPq] = useState('');
  const [pResults, setPResults] = useState<PokemonSetLite[] | null>(null);

  useEffect(() => { if (!isUserLoading && !user) router.replace(`/sign-in?redirect=/collection/sets/${id}`); }, [isUserLoading, user, router, id]);

  const token = async () => (await getCurrentUserIdToken()) ?? '';

  const load = useCallback(async () => {
    const res = await getTrackedSetAction((await getCurrentUserIdToken()) ?? '', id);
    if (res.success) { setSet(res.set); setRows(res.rows); setProgress(res.progress); setError(null); }
    else setError(res.error);
  }, [id]);
  useEffect(() => { if (user) load(); }, [user, load]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'owned' && !r.owned.length) return false;
      if (filter === 'missing' && r.owned.length) return false;
      if (filter === 'for-sale' && (r.owned.length || !r.forSale.length)) return false;
      if (needle && !`${r.number} ${r.name} ${r.note ?? ''}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, filter, q]);

  const openPaste = () => {
    setText(set && set.checklist.length && set.checklistSource !== 'pokemontcg' ? checklistToText(set.checklist) : '');
    setTextSource(set?.checklistSource === 'ai' ? 'ai' : 'import');
    setComplete(!!set?.checklistComplete && set.checklistSource !== 'pokemontcg');
    setEditor('paste');
  };

  const draftAI = async () => {
    setBusy('ai');
    try {
      const res = await draftChecklistWithAIAction(await token(), id);
      if (!res.success) { toast({ title: 'No AI draft', description: res.error, variant: 'destructive' }); return; }
      setText(res.text); setTextSource('ai'); setComplete(false); setEditor('paste');
      toast({ title: `AI drafted ${res.count} cards`, description: res.confident ? 'Check it against a checklist you trust before saving.' : 'The AI was not sure about this set. Check every line before saving.' });
    } finally { setBusy(null); }
  };

  const saveText = async () => {
    setBusy('save');
    try {
      const res = await saveChecklistAction(await token(), id, text, { source: textSource, complete });
      if (!res.success) { toast({ title: 'Could not save the checklist', description: res.error, variant: 'destructive' }); return; }
      toast({ title: res.saved ? `Saved ${res.saved} cards` : 'Checklist cleared', description: [res.skipped ? `${res.skipped} line${res.skipped === 1 ? '' : 's'} without a card number skipped.` : '', res.duplicates ? `${res.duplicates} duplicate number${res.duplicates === 1 ? '' : 's'} skipped.` : ''].filter(Boolean).join(' ') || undefined });
      setEditor(null);
      await load();
    } finally { setBusy(null); }
  };

  const clearChecklist = async () => {
    if (!window.confirm('Remove the saved checklist and go back to the community checklist?')) return;
    setBusy('clear');
    try {
      const res = await saveChecklistAction(await token(), id, '', {});
      if (!res.success) { toast({ title: 'Could not clear it', description: res.error, variant: 'destructive' }); return; }
      await load();
    } finally { setBusy(null); }
  };

  const searchPokemon = async () => {
    setBusy('psearch');
    try {
      const res = await searchPokemonSetsAction(await token(), pq || set?.setName || '');
      if (!res.success) { toast({ title: 'Search failed', description: res.error, variant: 'destructive' }); return; }
      setPResults(res.sets);
    } finally { setBusy(null); }
  };

  const importPokemon = async (s: PokemonSetLite) => {
    setBusy(`p:${s.id}`);
    try {
      const res = await importPokemonChecklistAction(await token(), id, s.id);
      if (!res.success) { toast({ title: 'Could not load the list', description: res.error, variant: 'destructive' }); return; }
      toast({ title: `Loaded ${res.saved} cards`, description: `${s.name} (${s.series})` });
      setEditor(null);
      await load();
    } finally { setBusy(null); }
  };

  const untrack = async () => {
    if (!window.confirm('Stop tracking this set? Your collection cards are not touched.')) return;
    setBusy('untrack');
    try {
      const res = await untrackSetAction(await token(), id);
      if (!res.success) { toast({ title: 'Could not stop tracking', description: res.error, variant: 'destructive' }); return; }
      router.push('/collection/sets');
    } finally { setBusy(null); }
  };

  if (error && !set) {
    return (
      <div className="space-y-4">
        <Link href="/collection/sets" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />Set tracker</Link>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert">{error}</div>
      </div>
    );
  }
  if (isUserLoading || !user || !set || !progress) {
    return <div className="py-16 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  const counts = {
    all: rows.length,
    owned: progress.owned,
    missing: progress.missing,
    'for-sale': progress.forSaleMissing,
  };

  return (
    <div className="space-y-6" data-testid="set-detail">
      <Link href="/collection/sets" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />Set tracker</Link>

      <div className="space-y-3 border-b border-border pb-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight font-headline">{setDisplayName(set)}</h1>
            <p className="text-sm mt-1 font-semibold" data-testid="set-progress-sentence">{progressSentence(set, progress)}</p>
          </div>
          <Button variant="ghost" size="sm" className="text-muted-foreground self-start" onClick={untrack} disabled={busy === 'untrack'}><Trash2 className="h-4 w-4 mr-1" />Stop tracking</Button>
        </div>
        <SetProgressBar owned={progress.owned} total={progress.total} className="h-3" />
        {progress.unnumbered > 0 && (
          <p className="text-xs text-muted-foreground">{progress.unnumbered} card{progress.unnumbered === 1 ? '' : 's'} from this set in your collection {progress.unnumbered === 1 ? 'has' : 'have'} no card number, so {progress.unnumbered === 1 ? 'it' : 'they'} can&apos;t be ticked off. Add the number on the card&apos;s page.</p>
        )}
      </div>

      <div className={cn('rounded-xl border p-4 space-y-3 text-sm', progress.partial ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-border bg-muted/30')} data-testid="checklist-source">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={progress.partial ? 'outline' : 'secondary'} className={cn('text-[10px]', progress.partial && 'border-amber-400')}>{progress.partial ? 'Partial checklist' : 'Full checklist'}</Badge>
          <span className="font-semibold">{checklistSourceLabel(set.checklistSource, set.checklistComplete)}</span>
        </div>
        {progress.partial && (
          <p className="text-xs">
            {set.checklistSource === 'community'
              ? 'This list only has cards that have been listed on Benched or saved in your collection, so the real set is bigger. Paste the full checklist for exact progress.'
              : 'Cards seen on Benched that aren\u2019t on your list are added too. Tick "This is the full set" when you save to lock it to your list.'}
          </p>
        )}
        {set.checklistSource === 'ai' && <p className="text-xs">AI drafts can have wrong names or numbers. Check them against the box or a checklist you trust.</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openPaste} data-testid="paste-checklist-btn"><Upload className="h-3.5 w-3.5 mr-1" />{set.checklist.length && set.checklistSource !== 'pokemontcg' ? 'Edit checklist' : 'Paste a checklist'}</Button>
          {set.category === 'pokemon' ? (
            <Button size="sm" variant="outline" onClick={() => { setPq(set.setName); setEditor('pokemon'); }}><Search className="h-3.5 w-3.5 mr-1" />Load official Pokémon list</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={draftAI} disabled={busy === 'ai'} data-testid="ai-draft-btn">
              {busy === 'ai' ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}Draft with AI
            </Button>
          )}
          {set.checklist.length > 0 && <Button size="sm" variant="ghost" onClick={clearChecklist} disabled={busy === 'clear'}>Clear checklist</Button>}
        </div>

        {editor === 'paste' && (
          <div className="space-y-2 pt-1 text-foreground" data-testid="paste-editor">
            {textSource === 'ai' && <p className="text-xs font-semibold text-amber-900">AI draft: check every line before saving. Fix or delete anything that&apos;s wrong.</p>}
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} className="font-mono text-xs bg-background" placeholder={'One card per line, number first:\n1 LeBron James - Lakers\n2 Stephen Curry - Warriors\n136 Victor Wembanyama RC\n\nCSV works too: number,name,team'} aria-label="Checklist" data-testid="checklist-text" />
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={complete} onCheckedChange={(v) => setComplete(v === true)} data-testid="checklist-complete" />
              This is the full set (progress counts only these cards)
            </label>
            <div className="flex gap-2">
              <Button size="sm" onClick={saveText} disabled={busy === 'save'} data-testid="save-checklist">{busy === 'save' ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1" />}Save checklist</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditor(null)}>Cancel</Button>
            </div>
          </div>
        )}

        {editor === 'pokemon' && (
          <div className="space-y-2 pt-1 text-foreground">
            <div className="flex gap-2">
              <Input value={pq} onChange={(e) => setPq(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchPokemon(); } }} className="bg-background" aria-label="Search Pokémon sets" />
              <Button size="sm" variant="outline" onClick={searchPokemon} disabled={busy === 'psearch'}>{busy === 'psearch' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}</Button>
            </div>
            {pResults && (pResults.length ? (
              <ul className="space-y-1">
                {pResults.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => importPokemon(s)} disabled={!!busy} className="w-full text-left rounded-lg border border-border bg-card px-3 py-2 text-sm hover:bg-muted flex items-center justify-between gap-2">
                      <span><span className="font-semibold">{s.name}</span> <span className="text-muted-foreground">· {s.series} · {String(s.releaseDate).slice(0, 4)} · {s.total} cards</span></span>
                      {busy === `p:${s.id}` && <Loader2 className="h-4 w-4 animate-spin" />}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-muted-foreground">No sets found.</p>)}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border border-border p-0.5" role="tablist" aria-label="Show">
          {(['all', 'owned', 'missing', 'for-sale'] as Filter[]).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={cn('rounded-md px-3 py-1.5 text-xs font-semibold', filter === f ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')} data-testid={`set-filter-${f}`}>
              {f === 'all' ? 'All' : f === 'owned' ? 'Owned' : f === 'missing' ? 'Missing' : 'Missing · for sale'} ({counts[f]})
            </button>
          ))}
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a card or number" className="max-w-[220px] h-9" aria-label="Find a card" />
        <Button asChild size="sm" variant="outline" className="ml-auto"><Link href="/sell/autofast?dest=collection"><Zap className="h-3.5 w-3.5 mr-1" />Scan cards</Link></Button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center space-y-2">
          <h2 className="text-lg font-bold">No cards known for this set yet</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">Nobody has listed or saved a numbered card from this set on Benched yet. Paste the checklist{set.category === 'pokemon' ? ', load the official Pokémon list,' : ' or draft one with AI'} to see the full set.</p>
        </div>
      ) : (
        <ul className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="set-grid">
          {shown.map((r) => {
            const have = r.owned.length > 0;
            const cheapest = r.forSale[0];
            return (
              <li key={r.key} className={cn('rounded-2xl border p-3 flex flex-col gap-2', have ? 'border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20' : 'border-dashed border-border bg-card')} data-testid="set-row" data-owned={have ? '1' : '0'}>
                <div className="flex items-start gap-2">
                  {have && r.owned[0].frontImageUrl ? (
                    <Link href={`/collection/${r.owned[0].id}`} className="shrink-0"><img src={r.owned[0].frontImageUrl} alt="" loading="lazy" className="h-14 w-10 rounded-md object-cover bg-muted" /></Link>
                  ) : cheapest?.imageUrl && !have ? (
                    <img src={cheapest.imageUrl} alt="" loading="lazy" className="h-14 w-10 shrink-0 rounded-md object-cover bg-muted opacity-70" />
                  ) : (
                    <div className={cn('h-14 w-10 shrink-0 rounded-md flex items-center justify-center text-[10px] font-bold', have ? 'bg-emerald-200 text-emerald-900' : 'bg-muted text-muted-foreground')}>#{r.number}</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-muted-foreground">#{r.number}</p>
                    <p className="text-sm font-bold leading-snug line-clamp-2" title={r.name}>{r.name}</p>
                    {r.note && <p className="text-[11px] text-muted-foreground line-clamp-1">{r.note}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {have ? <Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-600 text-white"><Check className="h-3 w-3 mr-0.5" />Owned{r.owned.length > 1 ? ` ×${r.owned.length}` : ''}</Badge> : <Badge variant="outline" className="text-[10px]">Missing</Badge>}
                  {r.rookie && <Badge variant="outline" className="text-[10px]">RC</Badge>}
                  {r.community && set.checklist.length > 0 && <Badge variant="outline" className="text-[10px]" title="Not on your saved checklist; seen on Benched or in your collection">Seen on Benched</Badge>}
                  {have && r.owned[0].parallel && <Badge variant="outline" className="text-[10px]">{r.owned[0].parallel}</Badge>}
                </div>
                {!have && (cheapest ? (
                  <Link href={cheapest.url} className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline" data-testid="set-row-for-sale">
                    For sale from {money(cheapest.price)}{r.forSale.length > 1 ? ` (${r.forSale.length} listings)` : ''}<ExternalLink className="h-3 w-3" />
                  </Link>
                ) : (
                  <Link href={r.searchUrl} className="mt-auto text-xs text-muted-foreground hover:text-foreground hover:underline">Search Benched</Link>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No cards match.</p>}
    </div>
  );
}
