'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Layers, Plus, Loader2, Search, RefreshCw, LayoutGrid, List as ListIcon, Tag, Camera, Zap, Grid3X3 } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils/ui';
import {
  checkAllCollectionValuesAction, checkCollectionValueAction, importLegacyCollectionAction,
  listCollectionAction, markCollectionItemForSaleAction,
} from '@/app/actions/collection/collection';
import { collectionTotals, filterAndSortItems, type CollectionItem, type CollectionSort, type CollectionStatus } from '@/lib/collection/item';
import { listTrackedSetsAction, type TrackedSetSummary } from '@/app/actions/collection/sets';
import { progressSentence } from '@/lib/collection/sets';
import ValueSparkline from './ValueSparkline';
import SetProgressBar from './sets/SetProgressBar';
import { money, STATUS_LABEL } from './format';

export default function CollectionClient() {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = useState<CollectionItem[] | null>(null);
  const [legacyCount, setLegacyCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<CollectionStatus | 'all'>('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<CollectionSort>('newest');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [busy, setBusy] = useState<string | null>(null);
  const [sets, setSets] = useState<TrackedSetSummary[]>([]);

  useEffect(() => {
    if (!isUserLoading && !user) router.replace('/sign-in?redirect=/collection');
  }, [isUserLoading, user, router]);

  const load = useCallback(async () => {
    const token = await getCurrentUserIdToken();
    if (!token) return;
    const res = await listCollectionAction(token);
    if (res.success) { setItems(res.items); setLegacyCount(res.legacyCount); setError(null); }
    else { setError(res.error); setItems((cur) => cur ?? []); }
  }, []);

  useEffect(() => { if (user) load(); }, [user, load]);

  // Set tracker progress (optional: the collection still works if this fails).
  useEffect(() => {
    if (!user) return;
    (async () => {
      const res = await listTrackedSetsAction((await getCurrentUserIdToken()) ?? '');
      if (res.success) setSets(res.sets);
    })().catch(() => {});
  }, [user]);

  const categories = useMemo(() => [...new Set((items || []).map((i) => i.subCategory || i.category).filter(Boolean))].sort(), [items]);
  const shown = useMemo(() => filterAndSortItems(items || [], { q, status, category, sort }), [items, q, status, category, sort]);
  const totals = useMemo(() => collectionTotals(items || []), [items]);

  const checkOne = async (item: CollectionItem) => {
    setBusy(`v:${item.id}`);
    try {
      const res = await checkCollectionValueAction((await getCurrentUserIdToken()) ?? '', item.id);
      if (!res.success) { toast({ title: 'Could not check value', description: res.error, variant: 'destructive' }); return; }
      setItems((cur) => (cur || []).map((i) => (i.id === item.id ? { ...i, lastValue: res.point, valueHistory: res.valueHistory } : i)));
      toast({ title: res.point.mid != null ? `About ${money(res.point.mid)}` : 'No recent sales found', description: res.point.mid != null ? `Range ${money(res.point.low)} – ${money(res.point.high)} from ${res.point.sampleSize ?? 0} sales.` : 'Try adding the year, set and card number for a better match.' });
    } finally { setBusy(null); }
  };

  const checkAll = async () => {
    setBusy('all');
    try {
      const res = await checkAllCollectionValuesAction((await getCurrentUserIdToken()) ?? '');
      if (!res.success) { toast({ title: 'Could not check values', description: res.error, variant: 'destructive' }); return; }
      await load();
      toast({ title: `Checked ${res.checked} card${res.checked === 1 ? '' : 's'}`, description: [res.skipped ? `${res.skipped} checked in the last 6 hours were skipped.` : '', res.remaining ? `${res.remaining} more to go: run it again later.` : '', res.failed ? `${res.failed} failed.` : ''].filter(Boolean).join(' ') || undefined });
    } finally { setBusy(null); }
  };

  const sell = async (item: CollectionItem) => {
    setBusy(`s:${item.id}`);
    try {
      const res = await markCollectionItemForSaleAction((await getCurrentUserIdToken()) ?? '', item.id);
      if (!res.success) { toast({ title: 'Could not start the listing', description: res.error, variant: 'destructive' }); return; }
      router.push(`/sell/create?edit=${res.listingId}`);
    } finally { setBusy(null); }
  };

  const importLegacy = async () => {
    setBusy('import');
    try {
      const res = await importLegacyCollectionAction((await getCurrentUserIdToken()) ?? '');
      if (!res.success) { toast({ title: 'Import failed', description: res.error, variant: 'destructive' }); return; }
      toast({ title: `Imported ${res.imported} card${res.imported === 1 ? '' : 's'}` });
      await load();
    } finally { setBusy(null); }
  };

  if (isUserLoading || !user || items === null) {
    return <div className="py-16 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-6" data-testid="collection-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-headline">My Collection</h1>
          <p className="text-sm text-muted-foreground mt-1">Your private list of cards. Only you can see it. Check values any time and list a card when you want to sell.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-2 text-right" data-testid="collection-total">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Est. value ({totals.valued}/{totals.count} valued)</span>
            <span className="text-lg font-black text-primary">{money(totals.estimatedValue)} AUD</span>
            {totals.costBasis > 0 && <span className="block text-[11px] text-muted-foreground">Paid {money(totals.costBasis)}</span>}
          </div>
          <Button asChild variant="outline" data-testid="collection-sets-btn"><Link href="/collection/sets"><Grid3X3 className="h-4 w-4 mr-1.5" />Set tracker</Link></Button>
          <Button asChild data-testid="collection-add-btn"><Link href="/collection/add"><Plus className="h-4 w-4 mr-1.5" />Add card</Link></Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert" data-testid="collection-error">{error}</div>
      )}

      {sets.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3" data-testid="collection-sets-strip">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold">Sets you&apos;re tracking</span>
            <Link href="/collection/sets" className="text-xs font-semibold text-primary hover:underline">All sets</Link>
          </div>
          <ul className="grid gap-3 sm:grid-cols-3">
            {sets.slice(0, 3).map((s) => (
              <li key={s.id}>
                <Link href={`/collection/sets/${s.id}`} className="block space-y-1.5 hover:opacity-90">
                  <p className="text-xs font-semibold leading-snug line-clamp-2">{progressSentence(s, s.progress)}</p>
                  <SetProgressBar owned={s.progress.owned} total={s.progress.total} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {legacyCount > 0 && (
        <div className="rounded-xl border border-border bg-muted/30 p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>You have {legacyCount} card{legacyCount === 1 ? '' : 's'} in your old collection list. Bring {legacyCount === 1 ? 'it' : 'them'} in here?</span>
          <Button size="sm" variant="secondary" onClick={importLegacy} disabled={busy === 'import'}>
            {busy === 'import' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Import'}
          </Button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center space-y-4">
          <Layers className="h-12 w-12 mx-auto text-muted-foreground" />
          <div className="space-y-1">
            <h2 className="text-xl font-bold">Your collection is empty</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">Scan cards with Autofast or SamCam, or add one by hand. AI fills in the details from the photos.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild><Link href="/sell/autofast?dest=collection"><Zap className="h-4 w-4 mr-1.5" />Scan with Autofast</Link></Button>
            <Button variant="outline" asChild><Link href="/samcam/capture?dest=collection"><Camera className="h-4 w-4 mr-1.5" />SamCam</Link></Button>
            <Button variant="outline" asChild><Link href="/collection/add">Add by hand</Link></Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search player, set, number, tag…" className="pl-9" aria-label="Search collection" data-testid="collection-search" />
            </div>
            <Select value={status} onValueChange={(v) => setStatus(v as any)}>
              <SelectTrigger className="w-[130px]" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="owned">Owned</SelectItem>
                <SelectItem value="for-sale">For sale</SelectItem>
                <SelectItem value="sold">Sold</SelectItem>
              </SelectContent>
            </Select>
            {categories.length > 1 && (
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-[160px]" aria-label="Category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={sort} onValueChange={(v) => setSort(v as CollectionSort)}>
              <SelectTrigger className="w-[150px]" aria-label="Sort"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest</SelectItem>
                <SelectItem value="oldest">Oldest</SelectItem>
                <SelectItem value="value-desc">Value: high–low</SelectItem>
                <SelectItem value="value-asc">Value: low–high</SelectItem>
                <SelectItem value="name">Name</SelectItem>
                <SelectItem value="year">Year</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex rounded-md border border-border">
              <Button type="button" size="icon" variant="ghost" className={cn('rounded-r-none', view === 'grid' && 'bg-muted')} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="ghost" className={cn('rounded-l-none', view === 'list' && 'bg-muted')} onClick={() => setView('list')} aria-label="List view"><ListIcon className="h-4 w-4" /></Button>
            </div>
            <Button type="button" variant="outline" onClick={checkAll} disabled={busy === 'all'} data-testid="collection-check-all">
              {busy === 'all' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}Check all values
            </Button>
          </div>

          <p className="text-xs text-muted-foreground">{shown.length} of {items.length} cards · {totals.cards} including duplicates</p>

          <ul className={view === 'grid' ? 'grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'space-y-2'} data-testid="collection-list">
            {shown.map((item) => (
              <li key={item.id} className={cn('rounded-2xl border border-border bg-card', view === 'grid' ? 'p-3 flex flex-col gap-2' : 'p-3 flex gap-3 items-center')} data-testid="collection-item">
                <Link href={`/collection/${item.id}`} className={view === 'grid' ? 'block' : 'shrink-0'}>
                  {item.frontImageUrl ? (
                    <img src={item.frontImageUrl} alt={item.title} loading="lazy" className={cn('rounded-xl object-cover bg-muted', view === 'grid' ? 'w-full aspect-[5/7]' : 'h-20 w-14')} />
                  ) : (
                    <div className={cn('rounded-xl bg-muted flex items-center justify-center text-[10px] text-muted-foreground', view === 'grid' ? 'w-full aspect-[5/7]' : 'h-20 w-14')}>No photo</div>
                  )}
                </Link>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap gap-1">
                    <Badge variant={item.status === 'owned' ? 'secondary' : 'outline'} className="text-[10px]">{STATUS_LABEL[item.status]}</Badge>
                    {item.gradingCompany !== 'Raw' && item.grade && <Badge variant="outline" className="text-[10px]">{item.gradingCompany} {item.grade}</Badge>}
                    {item.quantity > 1 && <Badge variant="outline" className="text-[10px]">×{item.quantity}</Badge>}
                  </div>
                  <Link href={`/collection/${item.id}`} className="block font-bold text-sm leading-snug line-clamp-2 hover:underline" title={item.title}>{item.title}</Link>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold">{item.lastValue?.mid != null ? `~${money(item.lastValue.mid)}` : 'Not valued'}</span>
                    <ValueSparkline history={item.valueHistory} />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Button type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => checkOne(item)} disabled={busy === `v:${item.id}` || item.status === 'sold'} data-testid="collection-check-value">
                      {busy === `v:${item.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Check value'}
                    </Button>
                    {item.status === 'owned' && (
                      <Button type="button" size="sm" className="h-8 px-2 text-xs text-slate-900" onClick={() => sell(item)} disabled={busy === `s:${item.id}`} data-testid="collection-sell">
                        {busy === `s:${item.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><Tag className="h-3.5 w-3.5 mr-1" />Sell</>}
                      </Button>
                    )}
                    {item.status === 'for-sale' && item.listingId && (
                      <Button asChild size="sm" variant="secondary" className="h-8 px-2 text-xs"><Link href={`/sell/create?edit=${item.listingId}`}>Listing</Link></Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No cards match these filters.</p>}
        </>
      )}
    </div>
  );
}
