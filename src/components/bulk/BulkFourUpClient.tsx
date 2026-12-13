'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Camera,
  CheckCircle2,
  FlipHorizontal2,
  Grid2x2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft } from '@/lib/bulk/process-card';
import {
  mirrorFourUpSlots,
  splitFourUpPhoto,
  type SlicedCardImage,
} from '@/lib/bulk/grid-4up';
import DraftReviewGrid from './DraftReviewGrid';

export default function BulkFourUpClient() {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  const frontCamRef = useRef<HTMLInputElement>(null);
  const frontLibRef = useRef<HTMLInputElement>(null);
  const backCamRef = useRef<HTMLInputElement>(null);
  const backLibRef = useRef<HTMLInputElement>(null);

  const [fronts, setFronts] = useState<SlicedCardImage[] | null>(null);
  const [backs, setBacks] = useState<SlicedCardImage[] | null>(null);
  const [mirrorBacks, setMirrorBacks] = useState(false);
  const [tier, setTier] = useState<'bronze' | 'silver'>('bronze');
  const [batchPrice, setBatchPrice] = useState<string>('5');
  const [enabled, setEnabled] = useState<[boolean, boolean, boolean, boolean]>([
    true,
    true,
    true,
    true,
  ]);
  const [slicing, setSlicing] = useState<'front' | 'back' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedDraftIds, setSavedDraftIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);

  // Revoke preview URLs on unmount
  useEffect(() => {
    return () => {
      fronts?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
    };
  }, [fronts, backs]);

  const handlePhotoPick =
    (side: 'front' | 'back') => async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      setSlicing(side);
      const rawUrl = URL.createObjectURL(file);
      try {
        const sliced = await splitFourUpPhoto(rawUrl);
        if (side === 'front') {
          fronts?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
          setFronts(sliced);
        } else {
          backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
          setBacks(sliced);
        }
      } catch (err: any) {
        toast({
          title: 'Could not split photo',
          description: err?.message || 'Try a clearer, full-resolution photo.',
          variant: 'destructive',
        });
      } finally {
        URL.revokeObjectURL(rawUrl);
        setSlicing(null);
      }
    };

  const orderedBacks =
    backs && backs.length === 4
      ? mirrorBacks
        ? mirrorFourUpSlots([backs[0], backs[1], backs[2], backs[3]])
        : backs
      : null;

  const selectedCount = enabled.filter(Boolean).length;

  const handleSaveBatch = async () => {
    if (!user) {
      router.push('/sign-in?redirect=%2Fsell%2Fbulk-4up');
      return;
    }
    if (!fronts || fronts.length !== 4 || selectedCount === 0) return;

    const parsedPrice = Number(batchPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      toast({
        title: 'Set a batch price',
        description: 'Enter a valid price greater than $0 for this batch.',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    const created: string[] = [];
    let failed = 0;

    try {
      for (let i = 0; i < 4; i++) {
        if (!enabled[i]) continue;
        const frontBlob = fronts[i].blob;
        const backBlob = orderedBacks ? orderedBacks[i].blob : null;
        try {
          const res = await createCardDraft(user.uid, frontBlob, backBlob, {
            price: parsedPrice,
            multiCardTier: tier,
          });
          if (res?.draftId) created.push(res.draftId);
        } catch {
          failed++;
        }
      }

      if (created.length > 0) {
        setSavedDraftIds((prev) => [...prev, ...created]);
        toast({
          title: `${created.length} draft${created.length === 1 ? '' : 's'} created`,
          description:
            failed > 0
              ? `${failed} slot(s) failed. You can review your saved drafts now or snap the next 4 cards.`
              : 'AI is filling details. Snap your next 4 cards or review drafts now.',
        });
        // Reset current batch for rapid next-4 capture
        fronts.forEach((f) => URL.revokeObjectURL(f.previewUrl));
        backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
        setFronts(null);
        setBacks(null);
        setMirrorBacks(false);
        setEnabled([true, true, true, true]);
      } else {
        toast({
          title: 'Save failed',
          description: 'Could not create drafts for this batch.',
          variant: 'destructive',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    fronts?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
    setFronts(null);
    setBacks(null);
    setMirrorBacks(false);
    setEnabled([true, true, true, true]);
  };

  if (reviewing) {
    return (
      <div className="space-y-3">
        <Button variant="outline" onClick={() => setReviewing(false)}>
          ← Back to 4-Up Bulk
        </Button>
        <DraftReviewGrid ids={savedDraftIds} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hidden native camera & library inputs */}
      <input ref={frontCamRef} type="file" accept="image/*" capture="environment" onChange={handlePhotoPick('front')} className="hidden" />
      <input ref={frontLibRef} type="file" accept="image/*" onChange={handlePhotoPick('front')} className="hidden" />
      <input ref={backCamRef} type="file" accept="image/*" capture="environment" onChange={handlePhotoPick('back')} className="hidden" />
      <input ref={backLibRef} type="file" accept="image/*" onChange={handlePhotoPick('back')} className="hidden" />

      {/* Top Status Bar */}
      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Grid2x2 className="h-4 w-4 text-primary" />
          <span>{savedDraftIds.length} drafts saved this session</span>
        </div>
        <div className="flex items-center gap-2">
          {fronts && (
            <Button type="button" variant="ghost" size="sm" onClick={handleReset} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5 mr-1" />
              Reset batch
            </Button>
          )}
          {savedDraftIds.length > 0 && (
            <Button type="button" size="sm" onClick={() => setReviewing(true)}>
              Review drafts ({savedDraftIds.length})
            </Button>
          )}
        </div>
      </div>

      {/* Batch Price & Package Group (persists across batches) */}
      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Package Group (applies to all 4 cards)
          </Label>
          <div className="flex items-center gap-2" role="radiogroup" aria-label="Package tier">
            {(['bronze', 'silver'] as const).map((t) => (
              <Button
                key={t}
                type="button"
                size="sm"
                variant={tier === t ? 'default' : 'outline'}
                onClick={() => {
                  setTier(t);
                  if (t === 'bronze' && batchPrice === '10') setBatchPrice('5');
                  if (t === 'silver' && batchPrice === '5') setBatchPrice('10');
                }}
                className="font-bold capitalize"
                aria-pressed={tier === t}
              >
                {t} Pack
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 sm:w-44">
          <Label htmlFor="bulk-4up-price" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Price per Card (AUD)
          </Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-muted-foreground">$</span>
            <Input
              id="bulk-4up-price"
              type="number"
              min="1"
              step="0.5"
              value={batchPrice}
              onChange={(e) => setBatchPrice(e.target.value)}
              className="pl-7 h-9 font-bold bg-background"
            />
          </div>
        </div>
      </div>

      {/* Step 1: Capture Fronts */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Badge variant="secondary" className="text-[10px] mb-1">Step 1</Badge>
            <h2 className="text-base font-bold">Place 4 cards in a 2×2 grid &amp; snap the fronts</h2>
            <p className="text-xs text-muted-foreground">
              Best for $2–$20 bulk &amp; bundle cards. Keep a small gap between cards on a plain mat.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => frontCamRef.current?.click()} disabled={slicing !== null || saving}>
              {slicing === 'front' ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
              {fronts ? 'Retake Fronts' : 'Snap 4 Fronts'}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => frontLibRef.current?.click()} disabled={slicing !== null || saving}>
              <ImagePlus className="h-4 w-4 mr-1.5" />
              Pick Photo
            </Button>
          </div>
        </div>

        {/* Step 2: Capture Backs (unlocked once fronts are sliced) */}
        {fronts && (
          <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-2">
            <div>
              <Badge variant="secondary" className="text-[10px] mb-1">Step 2 (Recommended)</Badge>
              <h2 className="text-base font-bold">Flip each card in place &amp; snap the backs</h2>
              <p className="text-xs text-muted-foreground">
                Flipped the whole sheet left-to-right instead? Tap <strong>Mirror L/R</strong> below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant={backs ? 'outline' : 'default'} onClick={() => backCamRef.current?.click()} disabled={slicing !== null || saving}>
                {slicing === 'back' ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
                {backs ? 'Retake Backs' : 'Snap 4 Backs'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => backLibRef.current?.click()} disabled={slicing !== null || saving}>
                <ImagePlus className="h-4 w-4 mr-1.5" />
                Pick Photo
              </Button>
              {backs && (
                <Button
                  type="button"
                  size="sm"
                  variant={mirrorBacks ? 'default' : 'outline'}
                  onClick={() => setMirrorBacks((v) => !v)}
                >
                  <FlipHorizontal2 className="h-4 w-4 mr-1.5" />
                  Mirror L/R
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Step 3: Preview 4 Sliced Cards */}
      {fronts && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {fronts.map((front, i) => {
              const back = orderedBacks?.[i];
              const isOn = enabled[i];
              return (
                <div
                  key={front.slot}
                  className={`rounded-xl border p-3 space-y-2 transition-opacity ${
                    isOn ? 'border-border bg-card' : 'border-dashed border-border bg-muted/30 opacity-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">{front.label}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEnabled((prev) => {
                          const next = [...prev] as [boolean, boolean, boolean, boolean];
                          next[i] = !next[i];
                          return next;
                        })
                      }
                      className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                    >
                      <CheckCircle2 className={`h-3.5 w-3.5 ${isOn ? 'text-emerald-600' : 'text-muted-foreground'}`} />
                      {isOn ? 'Include' : 'Skipped'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <img src={front.previewUrl} alt={`Front ${i + 1}`} className="w-full aspect-[5/7] object-cover rounded-lg border border-border bg-black" />
                      <div className="text-[10px] text-center text-muted-foreground">Front</div>
                    </div>
                    <div className="space-y-1">
                      {back ? (
                        <img src={back.previewUrl} alt={`Back ${i + 1}`} className="w-full aspect-[5/7] object-cover rounded-lg border border-border bg-black" />
                      ) : (
                        <div className="w-full aspect-[5/7] rounded-lg border border-dashed border-border bg-muted/40 flex items-center justify-center text-[10px] text-muted-foreground text-center p-2">
                          No back photo yet
                        </div>
                      )}
                      <div className="text-[10px] text-center text-muted-foreground">Back</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="lg"
              className="font-bold"
              onClick={handleSaveBatch}
              disabled={saving || selectedCount === 0}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
              Save {selectedCount} Draft{selectedCount === 1 ? '' : 's'} &amp; Run AI
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
