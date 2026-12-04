'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, BellOff, BellPlus, Eye, Loader2, Search, Trash2 } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { OrderNotificationsToggle } from '@/components/seller/OrderNotificationsToggle';
import {
  deleteSavedSearch, getSavedSearchAlertPrefs, listSavedSearches, saveSearch, setSavedSearchAlertPrefs, setSavedSearchAlerts,
  type SavedSearch,
} from '@/app/actions/saved-search/saved-search';
import { listWatchesAction, unwatchListingAction, updateWatchAction, type WatchedListing } from '@/app/actions/wants/wants';
import { buildWantParams, wantName, type WantForm } from '@/lib/wants/form';
import { criteriaToQueryString, describeCriteria } from '@/lib/saved-search/match';

const EMPTY: WantForm = { player: '', year: '', setName: '', parallel: '', grading: 'any', grade: 'any', category: 'any', maxPrice: '', q: '' };
const money = (n: number | null | undefined) => (n == null ? '-' : `$${Number(n).toFixed(2)}`);
const fieldLabel = 'text-xs font-bold uppercase tracking-wider text-muted-foreground';

export default function WantsClient() {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [searches, setSearches] = useState<SavedSearch[] | null>(null);
  const [watches, setWatches] = useState<WatchedListing[] | null>(null);
  const [alertsOn, setAlertsOn] = useState<boolean | null>(null);
  const [form, setForm] = useState<WantForm>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [targets, setTargets] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isUserLoading && !user) router.replace('/sign-in?redirect=/wants');
  }, [isUserLoading, user, router]);

  const load = useCallback(async () => {
    const token = await getCurrentUserIdToken();
    if (!token) return;
    const [s, w, prefs] = await Promise.all([
      listSavedSearches(token).catch(() => [] as SavedSearch[]),
      listWatchesAction(token),
      getSavedSearchAlertPrefs(token).catch(() => null),
    ]);
    setSearches(s);
    setWatches(w.success ? w.items : []);
    if (w.success) setTargets(Object.fromEntries(w.items.map((i) => [i.productId, i.targetPrice != null ? String(i.targetPrice) : ''])));
    if (prefs) setAlertsOn(prefs.alertsOn);
  }, []);

  useEffect(() => { if (user) load(); }, [user, load]);

  const set = (k: keyof WantForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const params = buildWantParams(form);
    if (!params) { toast({ title: 'Add a player, set or keyword', description: 'Tell us at least one thing to look for.', variant: 'destructive' }); return; }
    setSaving(true);
    try {
      const token = await getCurrentUserIdToken();
      if (!token) return;
      const res = await saveSearch(token, params, wantName(form));
      if (!res.success) { toast({ title: 'Could not save want', description: res.error, variant: 'destructive' }); return; }
      setForm(EMPTY);
      toast({ title: 'Want saved', description: "We'll alert you when a matching listing goes live." });
      await load();
    } finally { setSaving(false); }
  };

  const toggleSearch = async (s: SavedSearch, enabled: boolean) => {
    setSearches((cur) => cur?.map((x) => (x.id === s.id ? { ...x, alertsEnabled: enabled } : x)) ?? null);
    const token = await getCurrentUserIdToken();
    if (token) await setSavedSearchAlerts(token, s.id, enabled);
  };
  const removeSearch = async (s: SavedSearch) => {
    setSearches((cur) => cur?.filter((x) => x.id !== s.id) ?? null);
    const token = await getCurrentUserIdToken();
    if (token) await deleteSavedSearch(token, s.id);
  };
  const toggleWatch = async (w: WatchedListing, enabled: boolean) => {
    setWatches((cur) => cur?.map((x) => (x.id === w.id ? { ...x, alertsEnabled: enabled } : x)) ?? null);
    const token = await getCurrentUserIdToken();
    if (token) await updateWatchAction(token, w.productId, { alertsEnabled: enabled });
  };
  const saveTarget = async (w: WatchedListing) => {
    const token = await getCurrentUserIdToken();
    if (!token) return;
    const raw = targets[w.productId] ?? '';
    const res = await updateWatchAction(token, w.productId, { targetPrice: raw === '' ? null : raw });
    if (res.success) toast({ title: raw ? `We'll alert you at ${money(Number(raw))} or less` : 'Alert on any price drop' });
    else toast({ title: 'Could not save', description: res.error, variant: 'destructive' });
  };
  const removeWatch = async (w: WatchedListing) => {
    setWatches((cur) => cur?.filter((x) => x.id !== w.id) ?? null);
    const token = await getCurrentUserIdToken();
    if (token) await unwatchListingAction(token, w.productId);
  };
  const setAll = async (v: boolean) => {
    setAlertsOn(v);
    const token = await getCurrentUserIdToken();
    if (token) await setSavedSearchAlertPrefs(token, { alertsOn: v });
  };

  if (isUserLoading || !user || searches === null || watches === null) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" /></div>;
  }

  return (
    <section className="space-y-8" data-testid="wants-page">
      <header>
        <h1 className="text-3xl md:text-4xl font-black tracking-tight">My Wants</h1>
        <p className="text-sm text-muted-foreground">Tell us the cards you&apos;re hunting and the listings you&apos;re watching. We&apos;ll alert you in the bell when a match is listed or a price drops.</p>
      </header>

      <OrderNotificationsToggle compact variant="wants" />

      <form onSubmit={create} className="rounded-2xl border bg-slate-50/60 dark:bg-slate-900/40 p-4 space-y-3" data-testid="new-want-form">
        <h2 className="flex items-center gap-2 font-bold"><BellPlus className="h-4 w-4" aria-hidden /> Add a want</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <label className={`col-span-2 ${fieldLabel}`}>Player<Input className="mt-1 bg-white dark:bg-slate-950" placeholder="e.g. Victor Wembanyama" value={form.player} onChange={(e) => set('player')(e.target.value)} data-testid="want-player" /></label>
          <label className={fieldLabel}>Year<Input className="mt-1 bg-white dark:bg-slate-950" inputMode="numeric" maxLength={4} placeholder="e.g. 2023" value={form.year} onChange={(e) => set('year')(e.target.value.replace(/\D/g, ''))} /></label>
          <label className={fieldLabel}>Under $ (AUD)<Input className="mt-1 bg-white dark:bg-slate-950" inputMode="decimal" placeholder="Any" value={form.maxPrice} onChange={(e) => set('maxPrice')(e.target.value.replace(/[^\d.]/g, ''))} data-testid="want-max-price" /></label>
          <label className={`col-span-2 md:col-span-1 ${fieldLabel}`}>Set<Input className="mt-1 bg-white dark:bg-slate-950" placeholder="e.g. Prizm" value={form.setName} onChange={(e) => set('setName')(e.target.value)} /></label>
          <label className={`col-span-2 md:col-span-1 ${fieldLabel}`}>Parallel<Input className="mt-1 bg-white dark:bg-slate-950" placeholder="e.g. Silver" value={form.parallel} onChange={(e) => set('parallel')(e.target.value)} /></label>
          <div className={fieldLabel}>Grading
            <Select value={form.grading} onValueChange={set('grading')}>
              <SelectTrigger className="mt-1 bg-white dark:bg-slate-950" aria-label="Grading"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any</SelectItem>
                <SelectItem value="RAW">Raw (ungraded)</SelectItem>
                {['PSA', 'BGS', 'CGC', 'SGC'].map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className={fieldLabel}>Grade
            <Select value={form.grade} onValueChange={set('grade')} disabled={form.grading === 'RAW'}>
              <SelectTrigger className="mt-1 bg-white dark:bg-slate-950" aria-label="Grade"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any</SelectItem>
                {['10', '9.5', '9', '8.5', '8', '7'].map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className={`col-span-2 md:col-span-1 ${fieldLabel}`}>Category
            <Select value={form.category} onValueChange={set('category')}>
              <SelectTrigger className="mt-1 bg-white dark:bg-slate-950" aria-label="Category"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any</SelectItem>
                <SelectItem value="Collector Cards">Cards</SelectItem>
                <SelectItem value="Sneakers">Sneakers</SelectItem>
                <SelectItem value="Coins">Coins</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className={`col-span-2 md:col-span-3 ${fieldLabel}`}>Other keywords<Input className="mt-1 bg-white dark:bg-slate-950" placeholder="e.g. rookie auto /99" value={form.q} onChange={(e) => set('q')(e.target.value)} /></label>
        </div>
        <Button type="submit" disabled={saving} className="min-h-11 font-bold" data-testid="save-want">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellPlus className="h-4 w-4" />} Save want
        </Button>
      </form>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-xl font-black tracking-tight">Cards I want <span className="text-muted-foreground font-bold">({searches.length})</span></h2>
          {alertsOn !== null && (
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              New listing alerts
              <Switch checked={alertsOn} onCheckedChange={setAll} aria-label="New listing alerts for all wants" />
            </label>
          )}
        </div>
        {searches.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No wants yet. Add one above, or tap <b>Save search</b> on any browse or search page.
          </p>
        ) : (
          <ul className="divide-y rounded-2xl border" data-testid="want-searches">
            {searches.map((s) => {
              const qs = criteriaToQueryString(s.criteria);
              return (
                <li key={s.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link href={`/browse${qs ? `?${qs}` : ''}`} className="font-bold hover:underline">{s.name}</Link>
                    <p className="truncate text-xs text-muted-foreground">{describeCriteria(s.criteria)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button asChild variant="outline" size="sm" className="min-h-11"><Link href={`/browse${qs ? `?${qs}` : ''}`}><Search className="h-4 w-4" /> See matches</Link></Button>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      {s.alertsEnabled ? <Bell className="h-4 w-4" aria-hidden /> : <BellOff className="h-4 w-4" aria-hidden />}
                      <span className="sr-only sm:not-sr-only">Alerts</span>
                      <Switch checked={s.alertsEnabled} onCheckedChange={(v) => toggleSearch(s, v)} aria-label={`Alerts for ${s.name}`} />
                    </label>
                    <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => removeSearch(s)} aria-label={`Delete want ${s.name}`}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-xl font-black tracking-tight">Watching <span className="text-muted-foreground font-bold">({watches.length})</span></h2>
        {watches.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            You&apos;re not watching any listings. Tap <b>Watch price</b> on a listing to get an alert when its price drops.
          </p>
        ) : (
          <ul className="divide-y rounded-2xl border" data-testid="watched-listings">
            {watches.map((w) => {
              const live = w.status === 'available';
              const dropped = live && w.price != null && w.price < w.watchedPrice;
              return (
                <li key={w.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                      {w.imageUrl && <img src={w.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0">
                      {w.url ? <Link href={w.url} className="line-clamp-2 font-bold hover:underline">{w.title}</Link> : <p className="line-clamp-2 font-bold">{w.title}</p>}
                      <p className="text-sm">
                        <span className="font-bold">{money(w.price)}</span>
                        {dropped && <span className="ml-2 text-xs text-muted-foreground line-through">{money(w.watchedPrice)}</span>}
                        {dropped && <Badge className="ml-2" variant="secondary">Price dropped</Badge>}
                        {!live && <Badge className="ml-2" variant="outline">{w.status === 'sold' ? 'Sold' : 'No longer listed'}</Badge>}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Alert at $
                      <Input className="h-11 w-24" inputMode="decimal" placeholder="Any drop" value={targets[w.productId] ?? ''}
                        onChange={(e) => setTargets((t) => ({ ...t, [w.productId]: e.target.value.replace(/[^\d.]/g, '') }))}
                        onBlur={() => saveTarget(w)} aria-label={`Target price for ${w.title}`} />
                    </label>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <Eye className="h-4 w-4" aria-hidden />
                      <span className="sr-only">Alerts</span>
                      <Switch checked={w.alertsEnabled} onCheckedChange={(v) => toggleWatch(w, v)} aria-label={`Price alerts for ${w.title}`} />
                    </label>
                    <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => removeWatch(w)} aria-label={`Stop watching ${w.title}`}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
