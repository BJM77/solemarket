'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { getDraftListing, saveDraftListing } from '@/app/actions/seller/sell';
import { startBulkPublishJobAction, getBulkPublishJobAction } from '@/app/actions/seller/publish-jobs';
import { batchUpdateDraftsAction, discardDraftsAction } from '@/app/actions/seller/draft-batch';
import { getTierSettings } from '@/app/actions/marketplace/tier-actions';
import { priceCheckAction } from '@/app/actions/marketplace/price-check';
import { buildEbayAuSoldUrl, build130PointUrl } from '@/components/price-check/InlinePriceSuggestion';
import { loadDraftIds, removeDraftIds } from '@/lib/bulk/draft-store';
import { CONDITIONS } from '@/lib/listing-wizard/steps';
import {
  validateBatchPatch, describeBatchPatch, splitPublishable, applyPatchToRow, publishBlocker,
  type BatchPatch, type BatchTier, type SkippedDraft,
} from '@/lib/bulk/batch-edit';
import BatchEditPanel, { formToRawPatch, type BatchForm } from './BatchEditPanel';
import { TrendingUp, Loader2, Sparkles, ExternalLink, Trash2, X } from 'lucide-react';

const JOB_KEY = 'picksy:bulk-publish-job';
const CARD_CONDITIONS = CONDITIONS['Collector Cards'];

interface Row {
  id: string;
  title: string;
  price: number;
  condition: string;
  image?: string;
  imageCount: number;
  status: string;
  subCategory?: string;
  storefrontId?: string;
  multiCardTier?: string | null;
  multibuyEnabled?: boolean;
  isNegotiable?: boolean;
  isReverseBidding?: boolean;
  isDutchAuction?: boolean;
  allowLocalPickup?: boolean;
  brand?: string;
  dirty?: boolean;
  error?: string;
  busy?: boolean;
  suggestedPrice?: number | null;
  compSampleSize?: number;
  checkingPrice?: boolean;
}

type Confirm =
  | { kind: 'edit'; ids: string[]; patch: BatchPatch; lines: string[] }
  | { kind: 'publish'; label: string; ready: Row[]; skipped: SkippedDraft[] }
  | { kind: 'discard'; ids: string[] };

interface Report { title: string; items: SkippedDraft[] }

/** Review grid for Fast Bulk / Autofast drafts: inline edit, batch edit, sold-comp price suggestions, bulk publish and discard. */
export default function DraftReviewGrid({
  ids: extraIds = [],
  exclusive = false,
  goLive = false,
  emptyMessage,
}: {
  ids?: string[];
  /** Show only the given ids (4-Up Bulk batch) instead of every bulk draft remembered on this device. */
  exclusive?: boolean;
  /** Label the main publish button "Go Live". */
  goLive?: boolean;
  emptyMessage?: string;
}) {
  const { toast } = useToast();
  const { user, isUserLoading } = useUser();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<'selected' | 'all'>('all');
  const [publishing, setPublishing] = useState(false);
  const [working, setWorking] = useState(false);
  const [checkingAllPrices, setCheckingAllPrices] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [tierText, setTierText] = useState<Record<string, string>>({});
  const idKey = extraIds.join(',');
  const rowsRef = useRef<Row[]>(rows);
  rowsRef.current = rows;
  const titleOf = (id: string) => rowsRef.current.find((r) => r.id === id)?.title || id;

  useEffect(() => {
    let live = true;
    getTierSettings().then((s) => {
      if (!live || !s?.cards) return;
      const out: Record<string, string> = {};
      (['bronze', 'silver', 'gold'] as const).forEach((t) => {
        const r = s.cards[t];
        if (r?.quantity && r?.price) out[t] = `${r.quantity} for $${r.price}`;
      });
      setTierText(out);
    }).catch(() => { /* labels fall back to the tier name */ });
    return () => { live = false; };
  }, []);
  const tierLabel = useCallback((t: BatchTier) => {
    const name = t.charAt(0).toUpperCase() + t.slice(1);
    return tierText[t] ? `${name} (${tierText[t]})` : name;
  }, [tierText]);

  const load = useCallback(async () => {
    setLoading(true);
    const ids = Array.from(new Set([...(exclusive ? [] : loadDraftIds()), ...idKey.split(',').filter(Boolean)]));
    const token = (await getCurrentUserIdToken()) ?? '';
    if (!token) { setRows([]); setLoading(false); return; }
    const gone: string[] = [];
    const loaded = await Promise.all(ids.map(async (id): Promise<Row | null> => {
      try {
        const d = await getDraftListing(id, token);
        if (!d || !d.isDraft || d.status === 'deleted') { gone.push(id); return null; }
        const images = Array.isArray(d.imageUrls) ? d.imageUrls.filter(Boolean) : [];
        return {
          id,
          title: d.title || '',
          price: Number(d.price) || 0,
          condition: d.condition || '',
          image: images[0],
          imageCount: images.length,
          status: d.status,
          subCategory: d.subCategory || undefined,
          storefrontId: d.storefrontId || undefined,
          multiCardTier: d.multiCardTier || null,
          multibuyEnabled: !!d.multibuyEnabled,
          isNegotiable: !!d.isNegotiable,
          isReverseBidding: !!d.isReverseBidding,
          isDutchAuction: !!d.isDutchAuction,
          allowLocalPickup: !!d.allowLocalPickup,
          brand: d.brand || undefined,
        };
      } catch (e: any) { if (/not found/i.test(e?.message || '')) gone.push(id); return null; }
    }));
    if (gone.length) removeDraftIds(gone);
    setRows(loaded.filter((r): r is Row => !!r).reverse());
    setLoading(false);
  }, [idKey, exclusive, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!isUserLoading) void load(); }, [load, isUserLoading]);

  // Batch scope follows the selection: selected when something is ticked, else all.
  useEffect(() => { setScope(selected.size ? 'selected' : 'all'); }, [selected.size]);

  const patch = (id: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSelected = rows.length > 0 && selected.size === rows.length;
  const selectedRows = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected]);
  const dropRows = (ids: string[]) => {
    const gone = new Set(ids);
    setRows((rs) => rs.filter((r) => !gone.has(r.id)));
    setSelected((s) => { const next = new Set(s); ids.forEach((id) => next.delete(id)); return next; });
  };

  const suggestPriceForRow = async (r: Row): Promise<{ ok: boolean; rateLimited?: boolean }> => {
    if (!r.title || r.title.trim().length < 3) return { ok: true };
    patch(r.id, { checkingPrice: true });
    try {
      const token = (await getCurrentUserIdToken()) ?? '';
      const res = await priceCheckAction(token, { query: r.title, category: 'Collector Cards', condition: r.condition, productId: r.id });
      if (res.success && res.result.median != null) {
        patch(r.id, {
          suggestedPrice: res.result.median,
          compSampleSize: res.result.sampleSize,
          ...(r.price <= 0 ? { price: res.result.median, dirty: true } : {}),
        });
        return { ok: true };
      } else {
        const isRate = !res.success && /too many/i.test(res.error || '');
        patch(r.id, { suggestedPrice: null, compSampleSize: 0, ...(isRate ? { error: 'Rate limit reached' } : {}) });
        return { ok: !isRate, rateLimited: isRate };
      }
    } catch {
      patch(r.id, { suggestedPrice: null });
      return { ok: false };
    } finally {
      patch(r.id, { checkingPrice: false });
    }
  };

  const suggestAllPrices = async () => {
    setCheckingAllPrices(true);
    const targets = selected.size ? selectedRows : rows;
    let hitRateLimit = false;

    // Process with a small delay between calls so we don't burst the price check rate limit
    for (const r of targets) {
      if (hitRateLimit) break;
      const res = await suggestPriceForRow(r);
      if (res.rateLimited) {
        hitRateLimit = true;
        break;
      }
      // 150ms pacing between requests
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    setCheckingAllPrices(false);
    if (hitRateLimit) {
      toast({
        title: 'Price check rate limit reached',
        description: 'Checked as many comps as allowed. Try checking the remaining items in a few minutes.',
        variant: 'destructive',
      });
    } else {
      toast({ title: 'Sold-price check complete', description: 'Suggested prices from recent comps have been loaded.' });
    }
  };

  // ---- Batch edit: validate → confirm → write on the server → reflect results ----
  const reviewBatch = (form: BatchForm) => {
    const ids = (scope === 'selected' ? selectedRows : rows).map((r) => r.id);
    if (!ids.length) return;
    let valid: BatchPatch;
    try {
      valid = validateBatchPatch(formToRawPatch(form), CARD_CONDITIONS);
    } catch (e: any) {
      toast({ title: 'Check the batch fields', description: e?.message || 'Nothing to change.', variant: 'destructive' });
      return;
    }
    setConfirm({ kind: 'edit', ids, patch: valid, lines: describeBatchPatch(valid, tierLabel) });
  };

  const applyBatchEdit = async (ids: string[], p: BatchPatch) => {
    setWorking(true);
    try {
      const token = (await getCurrentUserIdToken()) ?? '';
      const res = await batchUpdateDraftsAction(ids, p, token);
      const done = new Set(res.done);
      setRows((rs) => rs.map((r) => {
        if (done.has(r.id)) return { ...applyPatchToRow(r, p), error: undefined };
        if (res.errors[r.id]) return { ...r, error: `Batch edit not applied: ${res.errors[r.id]}` };
        return r;
      }));
      const failed = Object.keys(res.errors);
      if (failed.length) {
        setReport({
          title: `Batch edit: ${res.done.length} of ${ids.length} updated, ${failed.length} not changed`,
          items: failed.map((id) => ({ id, title: titleOf(id), reason: res.errors[id] })),
        });
      }
      toast({
        title: `Updated ${res.done.length} of ${ids.length} draft${ids.length === 1 ? '' : 's'}`,
        ...(failed.length ? { description: `${failed.length} not changed, see the list above the grid.`, variant: 'destructive' as const } : {}),
      });
    } catch (e: any) {
      toast({ title: 'Batch edit failed', description: e?.message || 'Nothing was changed.', variant: 'destructive' });
    } finally {
      setWorking(false);
    }
  };

  const saveRow = async (r: Row, token: string) => {
    await saveDraftListing(token, {
      title: r.title.slice(0, 120),
      price: r.price,
      condition: r.condition,
      category: 'Collector Cards',
      // Keep the draft's storefront and sub-category so saving never moves it.
      ...(r.subCategory ? { subCategory: r.subCategory } : {}),
      ...(r.storefrontId ? { storefrontId: r.storefrontId } : {}),
      multiCardTier: r.multiCardTier ?? null,
    } as any, r.id);
    patch(r.id, { dirty: false });
  };

  const saveAll = async () => {
    const token = (await getCurrentUserIdToken()) ?? '';
    const dirty = rows.filter((r) => r.dirty);
    let failed = 0;
    await Promise.all(dirty.map((r) => saveRow(r, token).catch((e) => { failed++; patch(r.id, { error: e?.message }); })));
    toast({
      title: `Saved ${dirty.length - failed} of ${dirty.length} draft${dirty.length === 1 ? '' : 's'}`,
      ...(failed ? { description: `${failed} failed, see red notes.`, variant: 'destructive' as const } : {}),
    });
  };

  // ---- Bulk publish: skip drafts that aren't ready, report them, publish the rest in the background ----
  const reviewPublish = (label: string, targets: Row[]) => {
    if (!targets.length) return;
    const { ready, skipped } = splitPublishable(targets);
    setConfirm({ kind: 'publish', label, ready, skipped });
  };

  const publishBatch = async (targetRows: Row[], skipped: SkippedDraft[] = []) => {
    if (skipped.length) {
      setReport({ title: `${skipped.length} draft${skipped.length === 1 ? '' : 's'} skipped (not ready to publish)`, items: skipped });
      skipped.forEach((s) => patch(s.id, { error: `Not published: ${s.reason}` }));
    } else {
      setReport(null);
    }
    if (!targetRows.length) return;
    setPublishing(true);
    const token = (await getCurrentUserIdToken()) ?? '';
    // Save any unsaved edits first
    const dirtyTargets = targetRows.filter((r) => r.dirty);
    const saveFailed = new Set<string>();
    if (dirtyTargets.length) {
      await Promise.all(dirtyTargets.map((r) => saveRow(r, token).catch((e) => {
        saveFailed.add(r.id);
        patch(r.id, { error: `Save failed, not published: ${e?.message || 'unknown error'}` });
      })));
    }
    // Don't publish a row whose edits failed to save (it would go live with stale details).
    targetRows = targetRows.filter((r) => !saveFailed.has(r.id));
    if (!targetRows.length) { setPublishing(false); return; }
    targetRows.forEach((r) => patch(r.id, { busy: true, error: undefined }));

    let jobId: string;
    try {
      ({ jobId } = await startBulkPublishJobAction(targetRows.map((r) => r.id), token));
    } catch (err: any) {
      targetRows.forEach((r) => patch(r.id, { busy: false, error: err?.message || 'Could not start publishing' }));
      setPublishing(false);
      return;
    }
    try { localStorage.setItem(JOB_KEY, jobId); } catch { /* ignore */ }
    toast({
      title: `Publishing ${targetRows.length} listing${targetRows.length === 1 ? '' : 's'} in the background`,
      description: 'You can leave this page; publishing carries on. Come back to see results.',
    });
    setJobId(jobId);
  };

  // ---- Discard (soft delete) drafts ----
  const discard = async (ids: string[]) => {
    setWorking(true);
    try {
      const token = (await getCurrentUserIdToken()) ?? '';
      const res = await discardDraftsAction(ids, token);
      if (res.done.length) { removeDraftIds(res.done); dropRows(res.done); }
      const failed = Object.keys(res.errors);
      failed.forEach((id) => patch(id, { error: `Not discarded: ${res.errors[id]}` }));
      if (failed.length) {
        setReport({
          title: `Discard: ${res.done.length} of ${ids.length} removed, ${failed.length} kept`,
          items: failed.map((id) => ({ id, title: titleOf(id), reason: res.errors[id] })),
        });
      }
      toast({
        title: `Discarded ${res.done.length} of ${ids.length} draft${ids.length === 1 ? '' : 's'}`,
        ...(failed.length ? { description: `${failed.length} could not be discarded.`, variant: 'destructive' as const } : {}),
      });
    } catch (e: any) {
      toast({ title: 'Discard failed', description: e?.message || 'Nothing was removed.', variant: 'destructive' });
    } finally {
      setWorking(false);
    }
  };

  const runConfirm = () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    if (c.kind === 'edit') void applyBatchEdit(c.ids, c.patch);
    else if (c.kind === 'publish') void publishBatch(c.ready, c.skipped);
    else void discard(c.ids);
  };

  // Poll the background job and reflect progress in the grid.
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobProgress, setJobProgress] = useState<{ processed: number; total: number } | null>(null);
  useEffect(() => {
    if (jobId) return;
    try { const saved = localStorage.getItem(JOB_KEY); if (saved) { setJobId(saved); setPublishing(true); } } catch { /* ignore */ }
  }, [jobId]);
  useEffect(() => {
    if (!jobId || isUserLoading || !user) return;
    let stopped = false;
    const seen = new Set<string>();
    const tick = async () => {
      if (stopped) return;
      try {
        const token = (await getCurrentUserIdToken()) ?? '';
        const job = await getBulkPublishJobAction(jobId, token);
        if (stopped) return;
        if (!job) { try { localStorage.removeItem(JOB_KEY); } catch { /* ignore */ } setJobId(null); setJobProgress(null); setPublishing(false); return; }
        setJobProgress({ processed: job.processed, total: job.total });
        const fresh = job.published.filter((id) => !seen.has(id));
        fresh.forEach((id) => seen.add(id));
        if (fresh.length) {
          removeDraftIds(fresh);
          dropRows(fresh);
        }
        Object.entries(job.errors).forEach(([id, msg]) => patch(id, { busy: false, error: msg }));
        if (job.status === 'done' || job.status === 'failed') {
          try { localStorage.removeItem(JOB_KEY); } catch { /* ignore */ }
          setJobId(null); setJobProgress(null); setPublishing(false);
          const failedIds = Object.keys(job.errors);
          if (failedIds.length) {
            setReport((prev) => ({
              title: `Published ${job.published.length} of ${job.total}. ${failedIds.length} not published`,
              items: [
                ...(prev?.items || []).filter((s) => !job.errors[s.id]),
                ...failedIds.map((id) => ({ id, title: titleOf(id), reason: job.errors[id] })),
              ],
            }));
          }
          toast({
            title: `Published ${job.published.length} of ${job.total}`,
            description: failedIds.length ? 'Some need fixing, see the list above the grid.' : 'All selected cards are now live!',
          });
          return;
        }
      } catch { /* transient; retry */ }
      setTimeout(tick, 2500);
    };
    void tick();
    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, isUserLoading, user]);

  if (!isUserLoading && !user) return <p className="text-sm"><Link href="/sign-in?redirect=/sell/drafts-review" className="text-primary underline">Sign in</Link> to review your drafts.</p>;
  if (loading) return <p className="text-sm text-muted-foreground">Loading drafts…</p>;
  if (!rows.length) return <p className="text-sm text-muted-foreground">{emptyMessage ?? 'No Fast Bulk or Autofast drafts on this device yet.'}</p>;

  const readyCount = rows.filter((r) => !publishBlocker(r)).length;
  const missingPrice = rows.filter((r) => !r.isReverseBidding && !(r.price > 0));
  const busy = publishing || working;

  return (
    <div className="space-y-4" data-testid="draft-review-grid">
      {jobProgress && (
        <div role="status" className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-slate-800" data-testid="bulk-publish-progress">
          Publishing in the background: {jobProgress.processed} of {jobProgress.total} done. You can leave this page.
        </div>
      )}
      {report && (
        <div role="status" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-slate-800" data-testid="batch-report">
          <div className="flex items-start gap-2">
            <p className="font-semibold flex-1">{report.title}</p>
            <button type="button" aria-label="Dismiss" onClick={() => setReport(null)} className="text-slate-500 hover:text-slate-800"><X className="h-4 w-4" /></button>
          </div>
          <ul className="mt-1 list-disc pl-5 text-xs space-y-0.5">
            {report.items.map((s) => <li key={s.id}><span className="font-medium">{s.title}</span>: {s.reason}</li>)}
          </ul>
        </div>
      )}
      <BatchEditPanel
        conditions={CARD_CONDITIONS}
        tierLabel={tierLabel}
        selectedCount={selected.size}
        totalCount={rows.length}
        scope={scope}
        onScope={setScope}
        onReview={reviewBatch}
        busy={busy}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))} data-testid="select-all-btn">{allSelected ? 'Clear selection' : 'Select all'}</Button>
        {selected.size > 0 && !allSelected && (
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
        )}
        {missingPrice.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setSelected(new Set(missingPrice.map((r) => r.id)))}>Select missing price ({missingPrice.length})</Button>
        )}
        <span className="text-xs text-muted-foreground" data-testid="selected-count">{selected.size} of {rows.length} selected</span>
        <Button variant="outline" size="sm" onClick={saveAll} disabled={!rows.some((r) => r.dirty)}>Save changes</Button>
        <Button variant="outline" size="sm" onClick={suggestAllPrices} disabled={checkingAllPrices} data-testid="suggest-sold-prices-btn">
          {checkingAllPrices ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <TrendingUp className="h-3.5 w-3.5 mr-1.5 text-primary" />}
          Suggest prices from sold comps
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {selected.size > 0 && (
          <Button size="sm" variant="secondary" className="font-semibold" onClick={() => reviewPublish('selected', selectedRows)} disabled={busy} data-testid="publish-selected-btn">
            {publishing ? 'Publishing…' : `Publish selected (${selected.size})`}
          </Button>
        )}
        <Button
          size="sm"
          className="bg-primary hover:bg-orange-700 text-primary-foreground font-bold"
          onClick={() => reviewPublish('all ready', rows)}
          disabled={busy || !rows.length}
          data-testid="publish-all-background-btn"
        >
          <Sparkles className="h-3.5 w-3.5 mr-1.5" />
          {publishing ? 'Publishing…' : `${goLive ? 'Go Live' : 'Publish all ready'} (${readyCount} of ${rows.length})`}
        </Button>
        {selected.size > 0 && (
          <Button size="sm" variant="outline" className="text-red-700 border-red-200 hover:bg-red-50" onClick={() => setConfirm({ kind: 'discard', ids: [...selected] })} disabled={busy} data-testid="discard-selected-btn">
            <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Discard selected ({selected.size})
          </Button>
        )}
        {working && <span className="text-xs text-muted-foreground inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Saving…</span>}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent data-testid="batch-confirm">
          {confirm?.kind === 'edit' && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Change {confirm.ids.length} listing{confirm.ids.length === 1 ? '' : 's'}?</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-2 text-sm">
                    <p>This will change {confirm.ids.length} draft{confirm.ids.length === 1 ? '' : 's'}:</p>
                    <ul className="list-disc pl-5">{confirm.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                    <p className="text-xs">Everything else stays as it is. Drafts stay unpublished.</p>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={runConfirm} data-testid="batch-confirm-apply">Apply to {confirm.ids.length}</AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
          {confirm?.kind === 'publish' && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {confirm.ready.length ? `Publish ${confirm.ready.length} listing${confirm.ready.length === 1 ? '' : 's'}?` : 'Nothing is ready to publish'}
                </AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-2 text-sm">
                    {confirm.ready.length > 0 && <p>{confirm.ready.length} draft{confirm.ready.length === 1 ? '' : 's'} will go live and show on the site.</p>}
                    {confirm.skipped.length > 0 && (
                      <>
                        <p>{confirm.skipped.length} will be skipped until fixed:</p>
                        <ul className="list-disc pl-5 max-h-40 overflow-y-auto text-xs">{confirm.skipped.map((s) => <li key={s.id}>{s.title}: {s.reason}</li>)}</ul>
                      </>
                    )}
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={runConfirm} data-testid="batch-confirm-apply">
                  {confirm.ready.length ? `Publish ${confirm.ready.length}` : 'Show skipped list'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
          {confirm?.kind === 'discard' && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Discard {confirm.ids.length} draft{confirm.ids.length === 1 ? '' : 's'}?</AlertDialogTitle>
                <AlertDialogDescription>
                  They will be removed from this review list and from your drafts, and won&apos;t be published. This can&apos;t be undone from here.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep them</AlertDialogCancel>
                <AlertDialogAction onClick={runConfirm} className="bg-red-600 hover:bg-red-700" data-testid="batch-confirm-apply">
                  Discard {confirm.ids.length}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <li key={r.id} data-testid={`draft-row-${r.id}`} className={`rounded-xl border bg-white p-2.5 flex gap-2.5 ${selected.has(r.id) ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
            <div className="flex flex-col items-center gap-1">
              <input type="checkbox" aria-label="Select" checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="h-4 w-4 accent-[#f26c0d]" />
              {r.image
                ? <img src={r.image} alt="" className="h-24 w-[68px] rounded object-cover bg-muted" loading="lazy" />
                : <div className="h-24 w-[68px] rounded bg-muted" />}
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <Input className="h-8 text-sm" value={r.title} onChange={(e) => patch(r.id, { title: e.target.value, dirty: true })} aria-label="Title" />
              <div className="flex gap-1">
                <Input className="h-8 w-20 text-sm" inputMode="decimal" value={r.price || ''} placeholder="$" onChange={(e) => patch(r.id, { price: parseFloat(e.target.value) || 0, dirty: true })} aria-label="Price" />
                <select className="h-8 flex-1 min-w-0 rounded-md border border-input bg-white px-1 text-sm" value={r.condition} onChange={(e) => patch(r.id, { condition: e.target.value, dirty: true })} aria-label="Condition">
                  {!CARD_CONDITIONS.includes(r.condition) && r.condition && <option value={r.condition}>{r.condition}</option>}
                  {CARD_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                  className="h-8 w-24 rounded-md border border-input bg-white px-1 text-xs"
                  value={r.multiCardTier || ''}
                  onChange={(e) => patch(r.id, { multiCardTier: e.target.value || null, dirty: true })}
                  aria-label="Deal tier"
                  title="Multi-card deal tier"
                >
                  <option value="">Single</option>
                  <option value="bronze">Bronze</option>
                  <option value="silver">Silver</option>
                  <option value="gold">Gold</option>
                  {r.multiCardTier === 'platinum' && <option value="platinum">Platinum (old)</option>}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {r.suggestedPrice != null ? (
                  <button
                    type="button"
                    onClick={() => patch(r.id, { price: r.suggestedPrice!, dirty: true })}
                    className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 font-semibold hover:bg-emerald-100"
                    title="Click to apply suggested price from sold comps"
                  >
                    Sold median: ${r.suggestedPrice.toFixed(2)} ({r.compSampleSize} comps) — Use
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => suggestPriceForRow(r)}
                    disabled={r.checkingPrice || !r.title}
                    className="text-slate-600 hover:text-primary underline"
                  >
                    {r.checkingPrice ? 'Checking comps…' : 'Suggest price'}
                  </button>
                )}
                {r.title.trim().length >= 3 && (
                  <>
                    <a
                      href={buildEbayAuSoldUrl(r.title)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-slate-600 hover:text-primary underline"
                      title="Open eBay AU sold listings"
                    >
                      eBay Sold <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        try { await navigator.clipboard.writeText(r.title.trim()); } catch { /* ignore */ }
                        window.open(build130PointUrl(), '_blank', 'noopener,noreferrer');
                      }}
                      className="inline-flex items-center gap-0.5 text-slate-600 hover:text-primary underline"
                      title="Copy title and open 130point sales search"
                    >
                      130point <ExternalLink className="h-3 w-3" />
                    </button>
                  </>
                )}
                <Link href={`/sell/create?edit=${r.id}`} className="text-primary underline ml-auto">Full edit</Link>
                {r.dirty && <span className="text-muted-foreground">unsaved</span>}
                {r.busy && <span className="text-muted-foreground">publishing…</span>}
              </div>
              {(r.isNegotiable || r.isReverseBidding || r.isDutchAuction || r.allowLocalPickup || (r.multibuyEnabled && !r.multiCardTier) || r.brand) && (
                <div className="flex flex-wrap gap-1 text-[10px]" data-testid="row-flags">
                  {r.brand && <span className="rounded bg-slate-100 px-1.5 py-0.5">{r.brand}</span>}
                  {r.isNegotiable && <span className="rounded bg-sky-50 text-sky-800 px-1.5 py-0.5">Offers on</span>}
                  {r.isReverseBidding && <span className="rounded bg-violet-50 text-violet-800 px-1.5 py-0.5">Reverse bidding</span>}
                  {r.isDutchAuction && <span className="rounded bg-orange-50 text-orange-800 px-1.5 py-0.5">Price drop</span>}
                  {r.multibuyEnabled && !r.multiCardTier && <span className="rounded bg-emerald-50 text-emerald-800 px-1.5 py-0.5">Multi-buy</span>}
                  {r.allowLocalPickup && <span className="rounded bg-slate-100 px-1.5 py-0.5">Pickup</span>}
                </div>
              )}
              {r.error && <p className="text-xs text-red-600">{r.error}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
