'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  CheckCircle2,
  FlipHorizontal2,
  Grid2x2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Rocket,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft } from '@/lib/bulk/process-card';
import { TaskQueue } from '@/lib/bulk/queue';
import { getTierSettings } from '@/app/actions/marketplace/tier-actions';
import {
  createAutocardQuadrantDetector,
  getGridCropRects,
  getGridSlotLabels,
  splitFourUpPhoto,
  type BulkGridLayout,
  type PortraitTopSide,
  type SlicedCardImage,
} from '@/lib/bulk/grid-4up';
import {
  buildBatchDefaults,
  checkReadyForReview,
  describeCameraError,
  isCameraPermissionError,
  nextCaptureSide,
  pairFrontsAndBacks,
  priceAfterPackageChange,
  slotCountFor,
  slotsToSave,
  summarizeSaveOutcomes,
  type CaptureSide,
  type PackageTier,
  type SlotSaveOutcome,
} from '@/lib/bulk/four-up-flow';
import { loadCalibratedMat } from '@/lib/autocard/mat-calibration';
import DraftReviewGrid from './DraftReviewGrid';

const SIGN_IN_HREF = '/sign-in?redirect=%2Fsell%2Fbulk-4up';

function revoke(list: SlicedCardImage[] | null) {
  list?.forEach((x) => URL.revokeObjectURL(x.previewUrl));
}

export default function BulkFourUpClient() {
  const { user, isUserLoading } = useUser();
  const { toast } = useToast();

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadSideRef = useRef<CaptureSide>('front');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestRef = useRef(0);

  const [layout, setLayout] = useState<BulkGridLayout>('4up');
  const [portraitTopSide, setPortraitTopSide] = useState<PortraitTopSide>('left');
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null);
  const slotCount = slotCountFor(layout);
  const slotLabels = getGridSlotLabels(layout);

  const [cameraSide, setCameraSide] = useState<CaptureSide | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [streamTick, setStreamTick] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fronts, setFronts] = useState<SlicedCardImage[] | null>(null);
  const [backs, setBacks] = useState<SlicedCardImage[] | null>(null);
  const frontsRef = useRef(fronts);
  const backsRef = useRef(backs);
  frontsRef.current = fronts;
  backsRef.current = backs;
  const [mirrorBacks, setMirrorBacks] = useState(false);
  const [tier, setTier] = useState<PackageTier>('bronze');
  const [batchPrice, setBatchPrice] = useState<string>('5');
  const [tierText, setTierText] = useState<Partial<Record<PackageTier, string>>>({});
  const [enabled, setEnabled] = useState<boolean[]>([true, true, true, true, true, true]);
  const [acceptedReview, setAcceptedReview] = useState<Record<number, boolean>>({});
  const [slicing, setSlicing] = useState<CaptureSide | null>(null);
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Slots of the current batch already saved as drafts (so a retry only redoes the failed ones).
  const [savedSlots, setSavedSlots] = useState<Record<number, string>>({});
  // Every draft saved in this visit, for the review screen.
  const [sessionDraftIds, setSessionDraftIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);

  // ---------- Camera ----------

  const releaseStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    cameraRequestRef.current++; // any camera request still in flight is now stale
    releaseStream();
    setCameraSide(null);
    setCameraReady(false);
    setCameraError(null);
  }, [releaseStream]);

  const startCamera = useCallback(
    async (side: CaptureSide) => {
      const requestId = ++cameraRequestRef.current;
      releaseStream();
      setCameraSide(side);
      setCameraReady(false);
      setCameraError(null);

      const env = {
        hasMediaDevices: typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
        isSecureContext: typeof window !== 'undefined' && window.isSecureContext !== false,
      };
      if (!env.hasMediaDevices || !env.isSecureContext) {
        setCameraError(describeCameraError(null, env));
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
            audio: false,
          });
        } catch (firstErr) {
          if (isCameraPermissionError(firstErr)) throw firstErr;
          // Some devices reject the size hints: ask again for any camera.
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (requestId !== cameraRequestRef.current) {
          // Page closed or camera switched while the browser was asking: don't leave it running.
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setStreamTick((n) => n + 1);
      } catch (err) {
        if (requestId !== cameraRequestRef.current) return;
        setCameraError(describeCameraError(err, env));
      }
    },
    [releaseStream],
  );

  // Attach the stream to the <video> once it exists and start playback (Safari/Chrome may not autoplay on their own).
  useEffect(() => {
    const v = videoRef.current;
    const stream = streamRef.current;
    if (cameraSide && v && stream && v.srcObject !== stream) v.srcObject = stream;
    if (cameraSide && v && v.srcObject) void v.play().catch(() => undefined);
  }, [cameraSide, cameraError, cameraReady, streamTick]);

  // Open the camera as soon as the page opens; stop it and free previews when leaving.
  useEffect(() => {
    void startCamera('front');
    return () => {
      cameraRequestRef.current++; // eslint-disable-line react-hooks/exhaustive-deps
      releaseStream();
      revoke(frontsRef.current);
      revoke(backsRef.current);
    };
  }, [startCamera, releaseStream]);

  // Package labels such as "3 for $10", straight from the live bundle settings.
  useEffect(() => {
    let live = true;
    getTierSettings()
      .then((s) => {
        if (!live || !s?.cards) return;
        const out: Partial<Record<PackageTier, string>> = {};
        (['bronze', 'silver'] as const).forEach((t) => {
          const r = s.cards[t];
          if (r?.quantity && r?.price) out[t] = r.quantity + ' for $' + r.price;
        });
        setTierText(out);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // ---------- Capture ----------

  const applySliced = (side: CaptureSide, sliced: SlicedCardImage[]) => {
    if (side === 'front') {
      revoke(fronts);
      setFronts(sliced);
      setAcceptedReview({});
      setSavedSlots({});
      setSaveError(null);
    } else {
      revoke(backs);
      setBacks(sliced);
    }
    if (sliced.length < slotCount) {
      toast({
        title: 'Only ' + sliced.length + ' of ' + slotCount + ' cards found',
        description: 'Some cards could not be cut out of that photo. Retake it with every card inside the guides.',
        variant: 'destructive',
      });
    }
    // Fronts lead straight to backs (unless backs are already there, e.g. a retake).
    const next = nextCaptureSide(side);
    if (next && !(side === 'front' && backs)) {
      void startCamera(next);
    } else {
      stopCamera();
    }
  };

  const sliceSource = async (sourceUrl: string, side: CaptureSide) => {
    setSlicing(side);
    try {
      const savedBg = loadCalibratedMat(window.localStorage)?.background ?? 'auto';
      const sliced = await splitFourUpPhoto(sourceUrl, {
        layout,
        portraitTopSide,
        detect: createAutocardQuadrantDetector(savedBg),
      });
      applySliced(side, sliced);
    } catch (err: any) {
      toast({
        title: 'Could not split photo',
        description: err?.message || 'Try a clearer, full-resolution photo.',
        variant: 'destructive',
      });
    } finally {
      setSlicing(null);
    }
  };

  const captureFromCamera = async () => {
    const v = videoRef.current;
    const side = cameraSide;
    if (!v || !side || v.videoWidth <= 0 || v.videoHeight <= 0) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) {
      toast({ title: 'Capture failed', description: 'Canvas unavailable on this browser.', variant: 'destructive' });
      return;
    }
    ctx.drawImage(v, 0, 0, c.width, c.height);
    await sliceSource(c.toDataURL('image/jpeg', 0.92), side);
  };

  const openUploadPicker = (side: CaptureSide) => {
    uploadSideRef.current = side;
    uploadInputRef.current?.click();
  };

  const handleUploadPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const side = uploadSideRef.current;
    const rawUrl = URL.createObjectURL(file);
    try {
      await sliceSource(rawUrl, side);
    } finally {
      URL.revokeObjectURL(rawUrl);
    }
  };

  // ---------- Batch state ----------

  const pairs = fronts ? pairFrontsAndBacks(fronts, backs, layout, mirrorBacks) : [];
  const includedCount = pairs.filter((p) => enabled[p.slot]).length;

  const resetBatch = () => {
    revoke(fronts);
    revoke(backs);
    setFronts(null);
    setBacks(null);
    setMirrorBacks(false);
    setAcceptedReview({});
    setSavedSlots({});
    setSaveError(null);
    setEnabled(Array(6).fill(true));
  };

  const handleLayoutChange = (next: BulkGridLayout) => {
    if (next === layout) return;
    resetBatch();
    setLayout(next);
    void startCamera('front');
  };

  const handleReset = () => {
    resetBatch();
    void startCamera('front');
  };

  const handleReviewAndLive = async () => {
    const check = checkReadyForReview({
      hasFronts: !!fronts && fronts.length > 0,
      includedCount,
      priceRaw: batchPrice,
      signedIn: !!user,
    });
    if (!check.ok) {
      toast({ title: check.reason === 'signed-out' ? 'Sign in first' : 'Not ready yet', description: check.message, variant: 'destructive' });
      return;
    }
    if (!user || saving) return;

    const defaults = buildBatchDefaults(tier, check.price);
    const todo = slotsToSave(pairs.map((p) => p.slot), enabled, savedSlots);
    setSaveError(null);
    setSaving({ done: 0, total: todo.length });
    stopCamera();

    const outcomes: SlotSaveOutcome[] = [];
    let finished = 0;
    const queue = new TaskQueue<SlotSaveOutcome>({ concurrency: 3, retries: 0, retryDelayMs: 0 });
    for (const slot of todo) {
      const pair = pairs.find((p) => p.slot === slot);
      if (!pair) continue;
      queue.add('slot-' + slot, async () => {
        let outcome: SlotSaveOutcome;
        try {
          const res = await createCardDraft(user.uid, pair.front.blob, pair.back ? pair.back.blob : null, defaults);
          outcome = res?.draftId ? { slot, draftId: res.draftId } : { slot, error: 'No draft was created.' };
        } catch (err: any) {
          outcome = { slot, error: err?.message || 'Save failed.' };
        }
        outcomes.push(outcome);
        finished++;
        setSaving({ done: finished, total: todo.length });
        return outcome;
      });
    }
    await queue.onIdle();
    setSaving(null);

    const summary = summarizeSaveOutcomes(outcomes);
    const nowSaved = { ...savedSlots };
    outcomes.forEach((o) => {
      if (o.draftId) nowSaved[o.slot] = o.draftId;
    });
    setSavedSlots(nowSaved);

    if (summary.failedSlots.length > 0) {
      const names = summary.failedSlots.map((s) => slotLabels[s] ?? 'Card ' + (s + 1)).join(', ');
      setSaveError(
        summary.failedSlots.length + ' of ' + todo.length + ' could not be saved (' + names + '): ' +
          (summary.firstError || 'Save failed.') + ' Tap Review & Live to retry just those.',
      );
      toast({ title: 'Some cards did not save', description: summary.firstError || 'Save failed.', variant: 'destructive' });
      return;
    }

    // Everything included is saved: collect ids in slot order and open the review screen.
    const ids = pairs.filter((p) => enabled[p.slot] && nowSaved[p.slot]).map((p) => nowSaved[p.slot]);
    setSessionDraftIds((prev) => [...prev, ...ids.filter((id) => !prev.includes(id))]);
    toast({
      title: ids.length + ' draft' + (ids.length === 1 ? '' : 's') + ' saved',
      description: 'AI has filled in the details. Check them, then tap Go Live.',
    });
    resetBatch();
    setReviewing(true);
  };

  const backToCapture = () => {
    setReviewing(false);
    void startCamera('front');
  };

  // ---------- Review & Go Live ----------

  if (reviewing) {
    return (
      <div className="space-y-3">
        <Button variant="outline" onClick={backToCapture}>
          ← Snap more cards
        </Button>
        <DraftReviewGrid
          ids={sessionDraftIds}
          exclusive
          goLive
          emptyMessage="Nothing left to review here. Your cards are live or discarded. Tap Snap more cards to add the next batch."
        />
      </div>
    );
  }

  // ---------- Capture + Package & Price + Review & Live ----------

  const step = cameraSide === 'back' ? 2 : cameraSide === 'front' || !fronts ? 1 : 3;
  const steps = ['Fronts', 'Backs', 'Package & price', 'Review & Live'];
  const busy = slicing !== null || saving !== null;
  const gridText =
    layout === '6up' ? '3×2 grid' : layout === 'row4' ? '1×4 row' : layout === 'col4' ? '4×1 column' : '2×2 grid';

  return (
    <div className="space-y-5">
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadPicked}
        className="hidden"
        data-testid="bulk-upload-input"
      />

      {/* Progress */}
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold" aria-label="Steps">
        {steps.map((label, i) => (
          <li
            key={label}
            className={
              'rounded-full px-2.5 py-1 ' +
              (i + 1 === step
                ? 'bg-primary text-primary-foreground'
                : i + 1 < step
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-muted text-muted-foreground')
            }
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {/* Status bar + 4/6 card toggle */}
      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border p-0.5 text-xs" role="radiogroup" aria-label="Cards per shot">
            {([
              ['4up', '4 Grid (2×2)'],
              ['6up', '6 Grid (3×2)'],
              ['row4', '4 Row (Landscape)'],
              ['col4', '4 Column (Portrait)'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={layout === val}
                onClick={() => handleLayoutChange(val)}
                disabled={busy}
                className={
                  'rounded-md px-2.5 py-1 font-bold transition-colors ' +
                  (layout === val ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')
                }
              >
                {label}
              </button>
            ))}
          </div>
          {layout === 'col4' && (
            <div className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-0.5 text-xs" role="radiogroup" aria-label="Card tops direction">
              <span className="px-1.5 font-semibold text-amber-900 dark:text-amber-200">Card tops on:</span>
              {([
                ['left', '← Left'],
                ['right', 'Right →'],
              ] as const).map(([side, label]) => (
                <button
                  key={side}
                  type="button"
                  role="radio"
                  aria-checked={portraitTopSide === side}
                  onClick={() => setPortraitTopSide(side)}
                  disabled={busy}
                  className={
                    'rounded-md px-2 py-1 font-bold transition-colors ' +
                    (portraitTopSide === side ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-muted-foreground hover:text-foreground')
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <Grid2x2 className="h-4 w-4 text-primary" />
            <span>{sessionDraftIds.length} drafts saved</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {fronts && (
            <Button type="button" variant="ghost" size="sm" onClick={handleReset} disabled={busy}>
              <RotateCcw className="h-3.5 w-3.5 mr-1" />
              Reset batch
            </Button>
          )}
          {sessionDraftIds.length > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={() => { stopCamera(); setReviewing(true); }} disabled={busy}>
              Review drafts ({sessionDraftIds.length})
            </Button>
          )}
        </div>
      </div>

      {/* Camera: opens by itself, with a small Upload button beside the shutter */}
      {cameraSide && (
        <div className="rounded-2xl border border-primary/30 bg-slate-950 p-4 space-y-3 text-white shadow-lg" data-testid="bulk-camera-panel">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold flex items-center gap-2">
              <Camera className="h-4 w-4 text-primary" />
              Align {slotCount} {cameraSide === 'front' ? 'Fronts' : 'Backs'} in the {gridText} grid
            </div>
            <Button type="button" variant="ghost" size="icon" className="text-white hover:bg-white/10 h-8 w-8" onClick={stopCamera} aria-label="Close camera">
              <X className="h-4 w-4" />
            </Button>
          </div>

          {cameraError ? (
            <div role="alert" className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-4 text-xs text-rose-100 space-y-3" data-testid="bulk-camera-error">
              <p>{cameraError}</p>
              <Button type="button" size="sm" variant="secondary" onClick={() => void startCamera(cameraSide)}>
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                Retry Camera
              </Button>
            </div>
          ) : (() => {
            const vw = videoDims?.w ?? (layout === 'col4' ? 1080 : 1920);
            const vh = videoDims?.h ?? (layout === 'col4' ? 1920 : 1080);
            const guideRects = getGridCropRects(vw, vh, layout);
            const isPortraitStream = vw < vh;
            const orientationHint =
              layout === 'row4' && isPortraitStream
                ? 'Your camera is streaming in Portrait — rotate your phone sideways for bigger 4-Row cards, or switch to 4 Grid (2×2) / 4 Column (Portrait).'
                : layout === 'col4' && !isPortraitStream
                  ? 'Your camera is streaming in Landscape — hold your phone upright for bigger 4-Column cards, or switch to 4 Row (Landscape) / 4 Grid (2×2).'
                  : null;
            const strokeW = Math.max(2, Math.round(Math.min(vw, vh) * 0.0035));
            const cornerLen = Math.max(12, Math.round(Math.min(vw, vh) * 0.022));
            const fontSize = Math.max(14, Math.round(Math.min(vw, vh) * 0.018));

            return (
              <div className="space-y-2">
                {cameraReady && orientationHint && (
                  <p className="rounded-lg bg-amber-500/15 border border-amber-400/30 px-3 py-1.5 text-[11px] text-amber-200">
                    {orientationHint}
                  </p>
                )}
                <div
                  className="relative mx-auto rounded-xl overflow-hidden bg-black border border-white/15"
                  style={{
                    aspectRatio: `${vw} / ${vh}`,
                    maxHeight: '72vh',
                    width: `min(100%, calc(72vh * ${vw} / ${vh}))`,
                  }}
                >
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                      }
                      setCameraReady(true);
                    }}
                    onResize={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                      }
                    }}
                    className="w-full h-full object-contain"
                    data-testid="bulk-camera-video"
                  />
                  {!cameraReady && (
                    <div className="absolute inset-0 flex items-center justify-center text-xs text-white/80 gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> Starting camera…
                    </div>
                  )}
                  {/* SVG guide locked 1:1 to video pixel coordinates (vw × vh) so every box is an exact 5:7 sporting card */}
                  <svg
                    viewBox={`0 0 ${vw} ${vh}`}
                    preserveAspectRatio="xMidYMid meet"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    {guideRects.map((r, idx) => {
                      const rx = Math.round(Math.min(r.width, r.height) * 0.04);
                      const shortLabel = `${idx + 1} · ${r.label.replace(/\s*\(\d\)$/, '')}`;
                      const pillW = Math.min(r.width - 12, Math.round(shortLabel.length * fontSize * 0.62 + 18));
                      const pillH = Math.round(fontSize * 1.65);
                      const topTag = portraitTopSide === 'left' ? '← TOP' : 'TOP →';
                      const topTagW = Math.round(topTag.length * fontSize * 0.62 + 16);
                      return (
                        <g key={r.slot}>
                          <rect
                            x={r.x}
                            y={r.y}
                            width={r.width}
                            height={r.height}
                            rx={rx}
                            fill="rgba(0,0,0,0.12)"
                            stroke="#34d399"
                            strokeOpacity={0.85}
                            strokeWidth={strokeW}
                            strokeDasharray={`${strokeW * 3} ${strokeW * 2.5}`}
                          />
                          {/* Corner brackets */}
                          <path
                            d={`M${r.x},${r.y + cornerLen} L${r.x},${r.y} L${r.x + cornerLen},${r.y}`}
                            fill="none"
                            stroke="#6ee7b7"
                            strokeWidth={strokeW * 1.4}
                            strokeLinecap="round"
                          />
                          <path
                            d={`M${r.x + r.width - cornerLen},${r.y} L${r.x + r.width},${r.y} L${r.x + r.width},${r.y + cornerLen}`}
                            fill="none"
                            stroke="#6ee7b7"
                            strokeWidth={strokeW * 1.4}
                            strokeLinecap="round"
                          />
                          <path
                            d={`M${r.x},${r.y + r.height - cornerLen} L${r.x},${r.y + r.height} L${r.x + cornerLen},${r.y + r.height}`}
                            fill="none"
                            stroke="#6ee7b7"
                            strokeWidth={strokeW * 1.4}
                            strokeLinecap="round"
                          />
                          <path
                            d={`M${r.x + r.width - cornerLen},${r.y + r.height} L${r.x + r.width},${r.y + r.height} L${r.x + r.width},${r.y + r.height - cornerLen}`}
                            fill="none"
                            stroke="#6ee7b7"
                            strokeWidth={strokeW * 1.4}
                            strokeLinecap="round"
                          />
                          {/* Slot label pill */}
                          <rect
                            x={r.x + 8}
                            y={r.y + 8}
                            width={pillW}
                            height={pillH}
                            rx={6}
                            fill="rgba(0,0,0,0.78)"
                          />
                          <text
                            x={r.x + 16}
                            y={r.y + 8 + pillH * 0.72}
                            fill="#6ee7b7"
                            fontSize={fontSize}
                            fontWeight="800"
                            fontFamily="system-ui, sans-serif"
                          >
                            {shortLabel}
                          </text>
                          {/* Portrait top-of-card direction pill */}
                          {layout === 'col4' && (
                            <g>
                              <rect
                                x={r.x + r.width - topTagW - 8}
                                y={r.y + 8}
                                width={topTagW}
                                height={pillH}
                                rx={6}
                                fill="rgba(245,158,11,0.92)"
                              />
                              <text
                                x={r.x + r.width - topTagW}
                                y={r.y + 8 + pillH * 0.72}
                                fill="#020617"
                                fontSize={Math.round(fontSize * 0.9)}
                                fontWeight="900"
                                fontFamily="system-ui, sans-serif"
                              >
                                {topTag}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-2.5 text-xs bg-transparent border-white/30 text-white hover:bg-white/10 hover:text-white"
                onClick={() => openUploadPicker(cameraSide)}
                disabled={busy}
                data-testid="bulk-upload-btn"
              >
                <ImagePlus className="h-3.5 w-3.5 mr-1" />
                Upload
              </Button>
              {cameraSide === 'back' && (
                <Button type="button" size="sm" variant="ghost" className="h-8 px-2.5 text-xs text-white hover:bg-white/10 hover:text-white" onClick={stopCamera} disabled={busy}>
                  Skip backs
                </Button>
              )}
            </div>
            {!cameraError && (
              <Button type="button" className="font-bold" onClick={captureFromCamera} disabled={busy || !cameraReady} data-testid="bulk-capture-btn">
                {slicing ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
                Capture {slotCount} {cameraSide === 'front' ? 'Fronts' : 'Backs'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Camera closed and nothing captured yet */}
      {!cameraSide && !fronts && (
        <div className="rounded-2xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Place {slotCount} cards in a {gridText} grid</h2>
            <p className="text-xs text-muted-foreground">Keep a small gap between cards on a plain mat.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => void startCamera('front')} disabled={busy}>
              <Camera className="h-4 w-4 mr-1.5" />
              Open Camera
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => openUploadPicker('front')} disabled={busy}>
              <ImagePlus className="h-4 w-4 mr-1.5" />
              Upload
            </Button>
          </div>
        </div>
      )}

      {/* Captured cards (front/back pairs, in slot order) */}
      {fronts && (
        <div className="space-y-3">
          {!cameraSide && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void startCamera('front')} disabled={busy}>
                <Camera className="h-3.5 w-3.5 mr-1.5" />
                Retake Fronts
              </Button>
              <Button type="button" size="sm" variant={backs ? 'outline' : 'default'} onClick={() => void startCamera('back')} disabled={busy}>
                <Camera className="h-3.5 w-3.5 mr-1.5" />
                {backs ? 'Retake Backs' : 'Snap ' + slotCount + ' Backs'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => openUploadPicker('back')} disabled={busy}>
                <ImagePlus className="h-3.5 w-3.5 mr-1.5" />
                Upload backs
              </Button>
              {backs && (
                <Button type="button" size="sm" variant={mirrorBacks ? 'default' : 'outline'} onClick={() => setMirrorBacks((v) => !v)} disabled={busy}>
                  <FlipHorizontal2 className="h-3.5 w-3.5 mr-1.5" />
                  Mirror L/R
                </Button>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {pairs.map(({ slot, front, back }) => {
              const isOn = enabled[slot];
              return (
                <div
                  key={'slot-' + slot}
                  className={
                    'rounded-xl border p-2 space-y-2 transition-opacity ' +
                    (isOn ? 'border-border bg-card' : 'border-dashed border-border bg-muted/30 opacity-50')
                  }
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold truncate">{front.label}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEnabled((prev) => {
                          const next = [...prev];
                          next[slot] = !next[slot];
                          return next;
                        })
                      }
                      disabled={busy || !!savedSlots[slot]}
                      className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1 shrink-0"
                    >
                      <CheckCircle2 className={'h-3.5 w-3.5 ' + (savedSlots[slot] ? 'text-emerald-600' : isOn ? 'text-emerald-600' : 'text-muted-foreground')} />
                      {savedSlots[slot] ? 'Saved' : isOn ? 'Include' : 'Skipped'}
                    </button>
                  </div>
                  {front.needsReview && !acceptedReview[front.slot] && (
                    <button
                      type="button"
                      onClick={() => setAcceptedReview((prev) => ({ ...prev, [front.slot]: true }))}
                      title="Tilt or low confidence detected. Check the crop or retake. Tap to accept."
                      className="inline-flex items-center rounded-md border border-amber-500/50 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 hover:bg-amber-500/20 transition-colors"
                    >
                      Manual check · Accept
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-0.5">
                      <img src={front.previewUrl} alt={'Front ' + (slot + 1)} className="w-full aspect-[5/7] object-cover rounded-md border border-border bg-black" />
                      <div className="text-[10px] text-center text-muted-foreground">Front</div>
                    </div>
                    <div className="space-y-0.5">
                      {back ? (
                        <img src={back.previewUrl} alt={'Back ' + (slot + 1)} className="w-full aspect-[5/7] object-cover rounded-md border border-border bg-black" />
                      ) : (
                        <div className="w-full aspect-[5/7] rounded-md border border-dashed border-border bg-muted/40 flex items-center justify-center text-[10px] text-muted-foreground text-center p-1">
                          No back
                        </div>
                      )}
                      <div className="text-[10px] text-center text-muted-foreground">Back</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Package & price */}
      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4" data-testid="bulk-package-price">
        <div className="space-y-1.5">
          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Package (applies to all {slotCount} cards)
          </Label>
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Package tier">
            {(['bronze', 'silver'] as const).map((t) => (
              <Button
                key={t}
                type="button"
                size="sm"
                variant={tier === t ? 'default' : 'outline'}
                onClick={() => {
                  setTier(t);
                  setBatchPrice((p) => priceAfterPackageChange(t, p));
                }}
                className="font-bold capitalize"
                aria-pressed={tier === t}
                disabled={busy}
              >
                {t} Pack{tierText[t] ? ' · ' + tierText[t] : ''}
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
              inputMode="decimal"
              min="1"
              step="0.5"
              value={batchPrice}
              onChange={(e) => setBatchPrice(e.target.value)}
              className="pl-7 h-9 font-bold bg-background"
              disabled={busy}
            />
          </div>
        </div>
      </div>

      {/* Review & Live */}
      <div className="space-y-2">
        {saveError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-slate-800" data-testid="bulk-save-error">
            {saveError}
          </div>
        )}
        {!isUserLoading && !user && (
          <p className="text-sm text-slate-700">
            <Link href={SIGN_IN_HREF} className="text-primary underline">Sign in</Link> to save and publish these cards. Your photos stay here while you do.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {fronts
              ? includedCount + ' card' + (includedCount === 1 ? '' : 's') + ' at $' + (batchPrice || '0') + ' each. Next you check the AI details, then tap Go Live.'
              : 'Take or upload the fronts to continue.'}
          </p>
          <Button
            type="button"
            size="lg"
            className="font-bold"
            onClick={handleReviewAndLive}
            disabled={busy || !fronts || includedCount === 0}
            data-testid="bulk-review-live-btn"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Rocket className="h-4 w-4 mr-2" />}
            {saving
              ? 'Saving ' + Math.min(saving.done + 1, saving.total) + ' of ' + saving.total + '…'
              : Object.keys(savedSlots).length > 0
                ? 'Retry failed (' + slotsToSave(pairs.map((p) => p.slot), enabled, savedSlots).length + ')'
                : 'Review & Live (' + includedCount + ')'}
          </Button>
        </div>
      </div>
    </div>
  );
}
