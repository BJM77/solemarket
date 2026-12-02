'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BATCH_TIERS, type BatchTier } from '@/lib/bulk/batch-edit';

export type TriState = '' | 'on' | 'off';

export interface BatchForm {
  price: string;
  condition: string;
  tier: '' | 'none' | BatchTier;
  multibuy: TriState;
  offers: TriState;
  reverse: TriState;
  dutch: TriState;
  dutchDrop: string;
  dutchHours: string;
  dutchFloor: string;
  pickup: TriState;
  brand: string;
}

export const EMPTY_BATCH_FORM: BatchForm = {
  price: '', condition: '', tier: '', multibuy: '', offers: '', reverse: '', dutch: '',
  dutchDrop: '1', dutchHours: '24', dutchFloor: '0', pickup: '', brand: '',
};

/** Form → raw patch (validated by validateBatchPatch before it is shown or sent). */
export function formToRawPatch(f: BatchForm): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (f.price.trim()) p.price = f.price.replace(/[$,\s]/g, '');
  if (f.condition) p.condition = f.condition;
  if (f.tier) p.multiCardTier = f.tier === 'none' ? null : f.tier;
  const tri = (v: TriState, k: string) => { if (v) p[k] = v === 'on'; };
  tri(f.multibuy, 'multibuyEnabled');
  tri(f.offers, 'isNegotiable');
  tri(f.reverse, 'isReverseBidding');
  tri(f.dutch, 'isDutchAuction');
  if (f.dutch === 'on') {
    p.dutchAuctionDropAmount = f.dutchDrop;
    p.dutchAuctionIntervalHours = f.dutchHours;
    p.dutchAuctionFloorPrice = f.dutchFloor || '0';
  }
  tri(f.pickup, 'allowLocalPickup');
  if (f.brand.trim()) p.brand = f.brand;
  return p;
}

const selectCls = 'block h-9 rounded-md border border-input bg-white px-2 text-sm';

function Tri({ label, value, onChange, testId }: { label: string; value: TriState; onChange: (v: TriState) => void; testId?: string }) {
  return (
    <label className="text-xs font-medium">{label}
      <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value as TriState)} data-testid={testId}>
        <option value="">Keep current</option>
        <option value="on">On</option>
        <option value="off">Off</option>
      </select>
    </label>
  );
}

/** Batch edit fields. Blank / "Keep current" leaves that field alone on every listing. */
export default function BatchEditPanel({
  conditions, tierLabel, selectedCount, totalCount, scope, onScope, onReview, busy,
}: {
  conditions: readonly string[];
  tierLabel: (t: BatchTier) => string;
  selectedCount: number;
  totalCount: number;
  scope: 'selected' | 'all';
  onScope: (s: 'selected' | 'all') => void;
  onReview: (form: BatchForm) => void;
  busy: boolean;
}) {
  const [f, setF] = useState<BatchForm>(EMPTY_BATCH_FORM);
  const set = <K extends keyof BatchForm>(k: K, v: BatchForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const target = scope === 'selected' ? selectedCount : totalCount;

  return (
    <div className="rounded-xl border border-border bg-white p-3 space-y-3" data-testid="batch-edit-panel">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold">Batch edit</span>
        <label className="inline-flex items-center gap-1 text-xs">
          <input type="radio" name="batch-scope" checked={scope === 'selected'} disabled={!selectedCount} onChange={() => onScope('selected')} className="accent-[#f26c0d]" data-testid="batch-scope-selected" />
          Selected ({selectedCount})
        </label>
        <label className="inline-flex items-center gap-1 text-xs">
          <input type="radio" name="batch-scope" checked={scope === 'all'} onChange={() => onScope('all')} className="accent-[#f26c0d]" data-testid="batch-scope-all" />
          All in this list ({totalCount})
        </label>
        <span className="text-[11px] text-muted-foreground">Leave a field blank or on “Keep current” to leave it unchanged.</span>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium">Price (AUD)
          <Input className="w-24 h-9" inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} placeholder="Keep" data-testid="batch-price" />
        </label>
        <label className="text-xs font-medium">Condition
          <select className={selectCls} value={f.condition} onChange={(e) => set('condition', e.target.value)}>
            <option value="">Keep current</option>
            {conditions.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Deal tier
          <select className={selectCls} value={f.tier} onChange={(e) => set('tier', e.target.value as BatchForm['tier'])} data-testid="batch-tier">
            <option value="">Keep current</option>
            <option value="none">None (sell singly)</option>
            {BATCH_TIERS.map((t) => <option key={t} value={t}>{tierLabel(t)}</option>)}
          </select>
        </label>
        <Tri label="Multi-buy discount" value={f.multibuy} onChange={(v) => set('multibuy', v)} testId="batch-multibuy" />
        <Tri label="Make offer" value={f.offers} onChange={(v) => set('offers', v)} testId="batch-offers" />
        <Tri label="Reverse bidding" value={f.reverse} onChange={(v) => set('reverse', v)} testId="batch-reverse" />
        <Tri label="Price-drop auction" value={f.dutch} onChange={(v) => set('dutch', v)} testId="batch-dutch" />
        <Tri label="Local pickup" value={f.pickup} onChange={(v) => set('pickup', v)} testId="batch-pickup" />
        <label className="text-xs font-medium">Brand
          <Input className="w-32 h-9" value={f.brand} onChange={(e) => set('brand', e.target.value)} placeholder="Keep" maxLength={60} />
        </label>
      </div>
      {f.dutch === 'on' && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-orange-50 border border-orange-200 p-2">
          <span className="text-[11px] text-slate-700 self-center">Price drops by</span>
          <label className="text-xs font-medium">Drop ($)
            <Input className="w-20 h-9" inputMode="decimal" value={f.dutchDrop} onChange={(e) => set('dutchDrop', e.target.value)} />
          </label>
          <label className="text-xs font-medium">Every (hours)
            <Input className="w-20 h-9" inputMode="numeric" value={f.dutchHours} onChange={(e) => set('dutchHours', e.target.value)} />
          </label>
          <label className="text-xs font-medium">Floor ($)
            <Input className="w-20 h-9" inputMode="decimal" value={f.dutchFloor} onChange={(e) => set('dutchFloor', e.target.value)} />
          </label>
          <span className="text-[11px] text-muted-foreground self-center">Floor must be below each listing’s price.</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" className="h-9 font-semibold" onClick={() => onReview(f)} disabled={busy || !target} data-testid="batch-review-btn">
          Review changes for {target} listing{target === 1 ? '' : 's'}
        </Button>
        <Button size="sm" variant="ghost" className="h-9" onClick={() => setF(EMPTY_BATCH_FORM)} disabled={busy}>Reset fields</Button>
        <span className="text-muted-foreground text-[11px] ml-2">Quick presets:</span>
        <button type="button" onClick={() => setF((s) => ({ ...s, price: '5', tier: 'bronze' }))} className="rounded bg-slate-50 border border-slate-200 px-2 py-0.5 text-[11px] hover:border-primary font-medium">$5 + Bronze</button>
        <button type="button" onClick={() => setF((s) => ({ ...s, price: '5', tier: 'none' }))} className="rounded bg-slate-50 border border-slate-200 px-2 py-0.5 text-[11px] hover:border-primary font-medium">$5 flat (single)</button>
        <button type="button" onClick={() => setF((s) => ({ ...s, tier: 'none' }))} className="rounded bg-slate-50 border border-slate-200 px-2 py-0.5 text-[11px] hover:border-primary font-medium">Remove deals</button>
      </div>
    </div>
  );
}
