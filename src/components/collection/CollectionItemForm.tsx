'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Sparkles, ImagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { autoFillFromPhotos, uploadCollectionPhotos } from '@/lib/collection/capture';
import { CONDITIONS, GRADERS, type CollectionItem, type CollectionItemFields } from '@/lib/collection/item';

type FormState = Record<string, string>;

const TEXT_FIELDS: { key: keyof CollectionItemFields; label: string; placeholder?: string; type?: string }[] = [
  { key: 'player', label: 'Player / character', placeholder: 'e.g. Victor Wembanyama' },
  { key: 'year', label: 'Year', placeholder: '2023', type: 'number' },
  { key: 'brand', label: 'Brand', placeholder: 'Panini, Topps, Pokémon…' },
  { key: 'set', label: 'Set', placeholder: 'Prizm, Select, Base Set…' },
  { key: 'cardNumber', label: 'Card number', placeholder: '136' },
  { key: 'parallel', label: 'Parallel / variant', placeholder: 'Silver, Holo, /99…' },
  { key: 'subCategory', label: 'Card type', placeholder: 'Basketball Cards, Pokémon…' },
];

export function itemToForm(item?: Partial<CollectionItem> | null): FormState {
  const f: FormState = {};
  const keys = ['title', 'player', 'year', 'set', 'cardNumber', 'parallel', 'gradingCompany', 'grade', 'condition', 'brand', 'category', 'subCategory', 'description', 'purchasePrice', 'purchaseDate', 'quantity', 'notes'] as const;
  for (const k of keys) { const v = (item as any)?.[k]; f[k] = v == null ? '' : String(v); }
  f.tags = (item?.tags || []).join(', ');
  if (!f.gradingCompany) f.gradingCompany = 'Raw';
  if (!f.quantity) f.quantity = '1';
  return f;
}

/** Shared add/edit form: photos (front then back), AI auto-fill, card details, purchase info, notes and tags. */
export default function CollectionItemForm({ initial, submitLabel, onSubmit }: {
  initial?: CollectionItem | null;
  submitLabel: string;
  onSubmit: (input: Record<string, unknown>) => Promise<void>;
}) {
  const { user } = useUser();
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>(() => itemToForm(initial));
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const frontPreview = useMemo(() => (front ? URL.createObjectURL(front) : initial?.frontImageUrl || ''), [front, initial?.frontImageUrl]);
  const backPreview = useMemo(() => (back ? URL.createObjectURL(back) : initial?.backImageUrl || ''), [back, initial?.backImageUrl]);
  useEffect(() => () => { if (front) URL.revokeObjectURL(frontPreview); }, [front, frontPreview]);
  useEffect(() => () => { if (back) URL.revokeObjectURL(backPreview); }, [back, backPreview]);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const blobFor = async (file: File | null, url?: string) => {
    if (file) return file;
    if (!url) return null;
    try { const r = await fetch(url); return r.ok ? await r.blob() : null; } catch { return null; }
  };

  const autoFill = async () => {
    setAiBusy(true);
    try {
      const f = await blobFor(front, initial?.frontImageUrl);
      if (!f) { toast({ title: 'Add a front photo first', description: 'AI auto-fill reads the card from its photos.' }); return; }
      const b = await blobFor(back, initial?.backImageUrl);
      const res = await autoFillFromPhotos(f, b);
      if (!res.ok) { toast({ title: 'AI auto-fill failed', description: res.error || 'Fill in the details yourself, or try again.', variant: 'destructive' }); return; }
      let filled = 0;
      setForm((cur) => {
        const next = { ...cur };
        for (const [k, v] of Object.entries(res.fields)) {
          if (v == null || v === '') continue;
          // Only fill blanks (and the default Raw grader), never overwrite what the owner typed.
          if (!cur[k] || (k === 'gradingCompany' && cur[k] === 'Raw')) { next[k] = String(v); filled++; }
        }
        return next;
      });
      toast({ title: 'AI auto-fill done', description: filled ? 'Check the details before saving.' : 'Nothing new to fill in.' });
    } finally { setAiBusy(false); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      const [frontUrl] = front ? await uploadCollectionPhotos(user.uid, [front]) : [''];
      const [backUrl] = back ? await uploadCollectionPhotos(user.uid, [back]) : [''];
      await onSubmit({ ...form, frontImageUrl: frontUrl || undefined, backImageUrl: backUrl || undefined });
    } catch (err: any) {
      toast({ title: 'Could not save', description: err?.message || 'Please try again.', variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const photo = (side: 'front' | 'back', preview: string, onFile: (f: File | null) => void) => (
    <label className="flex flex-col items-center gap-1.5 cursor-pointer" data-testid={`collection-photo-${side}`}>
      <span className="text-xs font-semibold">{side === 'front' ? 'Front' : 'Back'}</span>
      {preview ? (
        <img src={preview} alt={`${side} of card`} className="w-28 aspect-[5/7] rounded-xl object-cover bg-muted border border-border" />
      ) : (
        <span className="w-28 aspect-[5/7] rounded-xl border border-dashed border-border bg-muted/40 flex flex-col items-center justify-center text-[11px] text-muted-foreground gap-1"><ImagePlus className="h-5 w-5" />Add photo</span>
      )}
      <input type="file" accept="image/*" className="sr-only" onChange={(e) => onFile(e.target.files?.[0] || null)} />
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-6" data-testid="collection-form">
      <div className="flex flex-wrap items-end gap-4">
        {photo('front', frontPreview, setFront)}
        {photo('back', backPreview, setBack)}
        <Button type="button" variant="outline" onClick={autoFill} disabled={aiBusy || (!front && !initial?.frontImageUrl)} data-testid="collection-autofill">
          {aiBusy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1.5" />}AI auto-fill
        </Button>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="c-title">Title</Label>
        <Input id="c-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Left blank, it's built from the details below" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {TEXT_FIELDS.map((f) => (
          <div key={f.key} className="space-y-1.5">
            <Label htmlFor={`c-${f.key}`}>{f.label}</Label>
            <Input id={`c-${f.key}`} type={f.type || 'text'} inputMode={f.type === 'number' ? 'numeric' : undefined} value={form[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />
          </div>
        ))}
        <div className="space-y-1.5">
          <Label>Grader</Label>
          <Select value={form.gradingCompany || 'Raw'} onValueChange={(v) => set('gradingCompany', v)}>
            <SelectTrigger aria-label="Grader"><SelectValue /></SelectTrigger>
            <SelectContent>{GRADERS.map((g) => <SelectItem key={g} value={g}>{g === 'Raw' ? 'Raw (ungraded)' : g}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {form.gradingCompany && form.gradingCompany !== 'Raw' ? (
          <div className="space-y-1.5">
            <Label htmlFor="c-grade">Grade</Label>
            <Input id="c-grade" value={form.grade} onChange={(e) => set('grade', e.target.value)} placeholder="10, 9.5…" />
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label>Condition</Label>
            <Select value={form.condition || ''} onValueChange={(v) => set('condition', v)}>
              <SelectTrigger aria-label="Condition"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>
                {[...new Set([...(form.condition && !(CONDITIONS as readonly string[]).includes(form.condition) ? [form.condition] : []), ...CONDITIONS])].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="c-pp">Purchase price ($)</Label>
          <Input id="c-pp" type="number" step="0.01" min="0" inputMode="decimal" value={form.purchasePrice} onChange={(e) => set('purchasePrice', e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-pd">Purchase date</Label>
          <Input id="c-pd" type="date" value={form.purchaseDate} onChange={(e) => set('purchaseDate', e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-qty">Quantity</Label>
          <Input id="c-qty" type="number" min="1" step="1" inputMode="numeric" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="c-tags">Tags</Label>
        <Input id="c-tags" value={form.tags} onChange={(e) => set('tags', e.target.value)} placeholder="rookie, PC, binder 2 (comma separated)" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-notes">Notes (private)</Label>
        <Textarea id="c-notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={3} placeholder="Where you got it, storage, anything else" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-desc">Description</Label>
        <Textarea id="c-desc" value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} placeholder="Used if you list it for sale later" />
      </div>

      <Button type="submit" className="text-slate-900 font-semibold" disabled={saving} data-testid="collection-save">
        {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}{submitLabel}
      </Button>
    </form>
  );
}
