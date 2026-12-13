'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft } from '@/lib/bulk/process-card';
import {
  createAutocardQuadrantDetector,
  getGridSlotLabels,
  mirrorGridSlots,
  splitFourUpPhoto,
  type BulkGridLayout,
  type SlicedCardImage,
} from '@/lib/bulk/grid-4up';
import { loadCalibratedMat } from '@/lib/autocard/mat-calibration';
import DraftReviewGrid from './DraftReviewGrid';

export default function BulkFourUpClient() {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  const frontLibRef = useRef<HTMLInputElement>(null);
  const backLibRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [layout, setLayout] = useState<BulkGridLayout>('6up');
  const slotCount = layout === '6up' ? 6 : 4;
  const slotLabels = getGridSlotLabels(layout);

  const [cameraSide, setCameraSide] = useState<'front' | 'back' | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fronts, setFronts] = useState<SlicedCardImage[] | null>(null);
  const [backs, setBacks] = useState<SlicedCardImage[] | null>(null);
  const [mirrorBacks, setMirrorBacks] = useState(false);
  const [tier, setTier] = useState<'bronze' | 'silver'>('bronze');
  const [batchPrice, setBatchPrice] = useState<string>('5');
  const [enabled, setEnabled] = useState<boolean[]>([true, true, true, true, true, true]);
  const [acceptedReview, setAcceptedReview] = useState<Record<number, boolean>>({});
  const [slicing, setSlicing] = useState<'front' | 'back' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedDraftIds, setSavedDraftIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraSide(null);
    setCameraError(null);
  }, []);

  const openCamera = useCallback(async (side: 'front' | 'back') => {
    setCameraError(null);
    setCameraSide(side);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setCameraError('Could not access camera. Check browser permissions or use Pick Photo.');
    }
  }, []);

  useEffect(() => {
    if (cameraSide && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraSide]);

  // Revoke preview URLs and stop camera on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      fronts?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
    };
  }, [fronts, backs]);

  const captureFromCamera = async () => {
    const v = videoRef.current;
    const side = cameraSide;
    if (!v || !side || v.videoWidth <= 0 || v.videoHeight <= 0) return;

    setSlicing(side);
    try {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.92);
      const savedBg = loadCalibratedMat(window.localStorage)?.background ?? 'auto';
      const sliced = await splitFourUpPhoto(dataUrl, {
        layout,
        detect: createAutocardQuadrantDetector(savedBg),
      });
      if (side === 'front') {
        fronts?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
        setFronts(sliced);
      } else {
        backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
        setBacks(sliced);
      }
      stopCamera();
    } catch (err: any) {
      toast({
        title: 'Capture failed',
        description: err?.message || 'Could not capture from camera.',
        variant: 'destructive',
      });
    } finally {
      setSlicing(null);
    }
  };

  const handlePhotoPick =
    (side: 'front' | 'back') => async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      setSlicing(side);
      const rawUrl = URL.createObjectURL(file);
      try {
        const savedBg = loadCalibratedMat(window.localStorage)?.background ?? 'auto';
        const sliced = await splitFourUpPhoto(rawUrl, {
          layout,
          detect: createAutocardQuadrantDetector(savedBg),
        });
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
    backs && backs.length === slotCount
      ? mirrorBacks
        ? mirrorGridSlots(backs, layout)
        : backs
      : null;

  const selectedCount = enabled.slice(0, slotCount).filter(Boolean).length;

  const handleLayoutChange = (next: BulkGridLayout) => {
    if (next === layout) return;
    fronts?.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    backs?.forEach((b) => URL.revokeObjectURL(b.previewUrl));
    setLayout(next);
    setFronts(null);
    setBacks(null);
    setMirrorBacks(false);
    setAcceptedReview({});
    setEnabled(Array(next === '6up' ? 6 : 4).fill(true));
  };

  const handleSaveBatch = async () => {
    if (!user) {
      router.push('/sign-in?redirect=%2Fsell%2Fbulk-4up');
      return;
    }
    if (!fronts || fronts.length === 0 || selectedCount === 0) return;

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
      for (let i = 0; i < fronts.length; i++) {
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
        setAcceptedReview({});
        setEnabled(Array(slotCount).fill(true));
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
    setAcceptedReview({});
    setEnabled(Array(slotCount).fill(true));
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
      {/* Hidden library file inputs */}
      <input ref={frontLibRef} type="file" accept="image/*" onChange={handlePhotoPick('front')} className="hidden" />
      <input ref={backLibRef} type="file" accept="image/*" onChange={handlePhotoPick('back')} className="hidden" />

      {/* Live 2x2 Camera Viewfinder */}
      {cameraSide && (
        <div className="rounded-2xl border border-primary/30 bg-slate-950 p-4 space-y-3 text-white shadow-lg">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold flex items-center gap-2">
              <Camera className="h-4 w-4 text-primary" />
              Align {slotCount} {cameraSide === 'front' ? 'Fronts' : 'Backs'} in the {layout === '6up' ? '3×2' : '2×2'} Grid
            </div>
            <Button type="button" variant="ghost" size="icon" className="text-white hover:bg-white/10 h-8 w-8" onClick={stopCamera}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          {cameraError ? (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-4 text-xs text-rose-100">
              {cameraError}
            </div>
          ) : (
            <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-black border border-white/15">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* Exact 5:7 Card Outlines matching getGridCropRects */}
              <div
                className={`absolute inset-[3%] grid ${
                  layout === '6up' ? 'grid-cols-3' : 'grid-cols-2'
                } grid-rows-2 gap-[2%] pointer-events-none`}
              >
                {slotLabels.map((label, idx) => (
                  <div key={label} className="flex items-center justify-center w-full h-full">
                    <div className="relative h-full max-w-full aspect-[5/7] border-2 border-dashed border-emerald-400/85 rounded-lg bg-black/10 p-1.5 flex items-start justify-start">
                      {/* Corner alignment brackets */}
                      <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-emerald-300 rounded-tl-md" />
                      <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-emerald-300 rounded-tr-md" />
                      <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-emerald-300 rounded-bl-md" />
                      <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-emerald-300 rounded-br-md" />
                      <span className="bg-black/75 text-emerald-300 text-[10px] font-black px-1.5 py-0.5 rounded">
                        {idx + 1} · {label.replace(/\s*\(\d\)$/, '')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" className="text-white hover:bg-white/10" onClick={stopCamera}>
              Cancel
            </Button>
            {!cameraError && (
              <Button
                type="button"
                className="font-bold"
                onClick={captureFromCamera}
                disabled={slicing !== null}
              >
                {slicing ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
                Capture {slotCount} {cameraSide === 'front' ? 'Fronts' : 'Backs'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Top Status Bar + 1-Tap 4/6 Card Grid Toggle */}
      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-border p-0.5 text-xs" role="radiogroup" aria-label="Cards per shot">
            {([
              ['6up', '6 Cards (3×2)'],
              ['4up', '4 Cards (2×2)'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={layout === val}
                onClick={() => handleLayoutChange(val)}
                className={`rounded-md px-2.5 py-1 font-bold transition-colors ${
                  layout === val
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <Grid2x2 className="h-4 w-4 text-primary" />
            <span>{savedDraftIds.length} drafts saved</span>
          </div>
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
            <h2 className="text-base font-bold">
              Place {slotCount} cards in a {layout === '6up' ? '3×2' : '2×2'} grid &amp; snap the fronts
            </h2>
            <p className="text-xs text-muted-foreground">
              Best for $2–$20 bulk &amp; bundle cards. Keep a small gap between cards on a plain mat.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => openCamera('front')} disabled={slicing !== null || saving}>
              {slicing === 'front' ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
              {fronts ? 'Retake Fronts' : `Snap ${slotCount} Fronts`}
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
              <Button type="button" size="sm" variant={backs ? 'outline' : 'default'} onClick={() => openCamera('back')} disabled={slicing !== null || saving}>
                {slicing === 'back' ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
                {backs ? 'Retake Backs' : `Snap ${slotCount} Backs`}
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
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold">{front.label}</span>
                      {front.needsReview && !acceptedReview[front.slot] && (
                        <button
                          type="button"
                          onClick={() =>
                            setAcceptedReview((prev) => ({ ...prev, [front.slot]: true }))
                          }
                          title="Tilt or low confidence detected — verify crop or retake. Click to accept."
                          className="inline-flex items-center rounded-md border border-amber-500/50 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 hover:bg-amber-500/20 transition-colors"
                        >
                          Manual check · Accept
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEnabled((prev) => {
                          const next = [...prev];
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
