'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Crosshair,
  FlipHorizontal2,
  Loader2,
  Lock,
  RotateCcw,
  Undo2,
  Unlock,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft } from '@/lib/bulk/process-card';
import {
  buildStageBoxFromTwoTaps,
  clearStageBox,
  framePixelDiff,
  loadStageBox,
  pairFrontsAndBacks,
  saveStageBox,
  type NormPoint,
  type StageBox,
} from '@/lib/autocard/lock-stage';
import DraftReviewGrid from '@/components/bulk/DraftReviewGrid';

interface CapturedSide {
  blob: Blob;
  previewUrl: string;
}

type PassMode = 'fronts' | 'backs';

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // ignore audio errors
  }
}

export default function LockStageClient() {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const motionPhaseRef = useRef<'armed' | 'settling'>('armed');
  const stillFramesRef = useRef(0);
  const lastSnapAtRef = useRef(0);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [stageBox, setStageBox] = useState<StageBox | null>(null);
  const [tapFirst, setTapFirst] = useState<NormPoint | null>(null);
  const [autoSnap, setAutoSnap] = useState(true);
  const [motionStatus, setMotionStatus] = useState<'waiting' | 'settling' | 'snapped'>('waiting');
  const [flash, setFlash] = useState(false);

  const [pass, setPass] = useState<PassMode>('fronts');
  const [fronts, setFronts] = useState<CapturedSide[]>([]);
  const [backs, setBacks] = useState<CapturedSide[]>([]);
  const [reverseBacks, setReverseBacks] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedDraftIds, setSavedDraftIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);

  // Load saved stage box
  useEffect(() => {
    const saved = loadStageBox(window.localStorage);
    if (saved) setStageBox(saved);
  }, []);

  // Start rear camera on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        if (active) {
          setCameraError('Could not access camera. Please allow camera permissions and reload.');
        }
      }
    })();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Cleanup preview URLs on unmount
  useEffect(() => {
    return () => {
      fronts.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      backs.forEach((b) => URL.revokeObjectURL(b.previewUrl));
    };
  }, [fronts, backs]);

  const snapCurrentStage = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !stageBox || v.videoWidth <= 0 || v.videoHeight <= 0) return;

    // Prevent double-firing within 900ms
    const now = Date.now();
    if (now - lastSnapAtRef.current < 900) return;
    lastSnapAtRef.current = now;

    // In backs pass, stop automatically once we have matched all fronts
    if (pass === 'backs' && backs.length >= fronts.length) return;

    const sx = Math.round(stageBox.x * v.videoWidth);
    const sy = Math.round(stageBox.y * v.videoHeight);
    const sw = Math.max(16, Math.round(stageBox.width * v.videoWidth));
    const sh = Math.max(16, Math.round(stageBox.height * v.videoHeight));

    const outW = Math.min(1400, sw);
    const outH = Math.round(outW * (sh / sw));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, outW, outH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
    );
    if (!blob) return;

    const captured: CapturedSide = {
      blob,
      previewUrl: URL.createObjectURL(blob),
    };

    playBeep();
    setFlash(true);
    setMotionStatus('snapped');
    setTimeout(() => {
      setFlash(false);
      setMotionStatus('waiting');
    }, 350);

    if (pass === 'fronts') {
      setFronts((prev) => [...prev, captured]);
    } else {
      setBacks((prev) => [...prev, captured]);
    }
  }, [stageBox, pass, backs.length, fronts.length]);

  // Hands-free motion-settle loop when Stage is locked and Auto-Snap is ON
  useEffect(() => {
    if (!stageBox || !autoSnap || reviewing || saving) return;
    if (pass === 'backs' && backs.length >= fronts.length) return;

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 64;
    sampleCanvas.height = 64;
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) return;

    prevGrayRef.current = null;
    motionPhaseRef.current = 'armed';
    stillFramesRef.current = 0;

    const interval = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.videoWidth <= 0 || v.videoHeight <= 0) return;

      const sx = Math.round(stageBox.x * v.videoWidth);
      const sy = Math.round(stageBox.y * v.videoHeight);
      const sw = Math.max(8, Math.round(stageBox.width * v.videoWidth));
      const sh = Math.max(8, Math.round(stageBox.height * v.videoHeight));

      sampleCtx.drawImage(v, sx, sy, sw, sh, 0, 0, 64, 64);
      const data = sampleCtx.getImageData(0, 0, 64, 64).data;
      const gray = new Uint8Array(64 * 64);
      for (let i = 0; i < gray.length; i++) {
        const o = i * 4;
        gray[i] = (data[o] * 77 + data[o + 1] * 150 + data[o + 2] * 29) >> 8;
      }

      const prev = prevGrayRef.current;
      prevGrayRef.current = gray;
      if (!prev) return;

      const diff = framePixelDiff(prev, gray);

      if (motionPhaseRef.current === 'armed') {
        if (diff > 13) {
          motionPhaseRef.current = 'settling';
          stillFramesRef.current = 0;
          setMotionStatus('settling');
        }
      } else {
        if (diff < 4.5) {
          stillFramesRef.current++;
          if (stillFramesRef.current >= 5) {
            motionPhaseRef.current = 'armed';
            stillFramesRef.current = 0;
            void snapCurrentStage();
          }
        } else {
          stillFramesRef.current = 0;
        }
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [stageBox, autoSnap, reviewing, saving, pass, backs.length, fronts.length, snapCurrentStage]);

  // Handle 2-tap corner calibration directly on the video element
  const handleVideoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (stageBox) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pt: NormPoint = {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };

    if (!tapFirst) {
      setTapFirst(pt);
    } else {
      const box = buildStageBoxFromTwoTaps(tapFirst, pt, 0.03);
      setStageBox(box);
      saveStageBox(window.localStorage, box);
      setTapFirst(null);
      toast({
        title: 'Stage Locked',
        description: 'Swap cards in place — Auto-Snap will capture each card once it settles.',
      });
    }
  };

  const handleRecalibrate = () => {
    clearStageBox(window.localStorage);
    setStageBox(null);
    setTapFirst(null);
  };

  const handleUndoLast = () => {
    if (pass === 'fronts' && fronts.length > 0) {
      const last = fronts[fronts.length - 1];
      URL.revokeObjectURL(last.previewUrl);
      setFronts((prev) => prev.slice(0, -1));
    } else if (pass === 'backs' && backs.length > 0) {
      const last = backs[backs.length - 1];
      URL.revokeObjectURL(last.previewUrl);
      setBacks((prev) => prev.slice(0, -1));
    }
  };

  const pairs = useMemo(
    () => pairFrontsAndBacks(fronts, backs, reverseBacks),
    [fronts, backs, reverseBacks]
  );

  // Next front card waiting for its back (shown as reference during Pass 2)
  const nextExpectedFrontIndex =
    pass === 'backs' && backs.length < fronts.length
      ? reverseBacks
        ? fronts.length - 1 - backs.length
        : backs.length
      : null;

  const handleSaveAll = async () => {
    if (!user) {
      router.push('/sign-in?redirect=%2Fsell%2Flock-stage');
      return;
    }
    if (pairs.length === 0) return;

    setSaving(true);
    const created: string[] = [];
    let failed = 0;

    try {
      for (const pair of pairs) {
        try {
          const res = await createCardDraft(
            user.uid,
            pair.front.blob,
            pair.back ? pair.back.blob : null,
            {}
          );
          if (res?.draftId) created.push(res.draftId);
        } catch {
          failed++;
        }
      }

      if (created.length > 0) {
        setSavedDraftIds((prev) => [...prev, ...created]);
        toast({
          title: `${created.length} card draft${created.length === 1 ? '' : 's'} created`,
          description:
            failed > 0
              ? `${failed} card(s) failed. You can review your drafts now.`
              : 'All fronts & backs paired and queued for AI fill!',
        });
        fronts.forEach((f) => URL.revokeObjectURL(f.previewUrl));
        backs.forEach((b) => URL.revokeObjectURL(b.previewUrl));
        setFronts([]);
        setBacks([]);
        setPass('fronts');
        setReviewing(true);
      } else {
        toast({
          title: 'Save failed',
          description: 'Could not save drafts from this stack.',
          variant: 'destructive',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  if (reviewing) {
    return (
      <div className="space-y-3">
        <Button variant="outline" onClick={() => setReviewing(false)}>
          ← Back to Lock Stage
        </Button>
        <DraftReviewGrid ids={savedDraftIds} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Bar: Pass Indicator + Auto-Snap + Recalibrate */}
      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant={pass === 'fronts' ? 'default' : 'secondary'} className="text-xs font-bold">
            1. Fronts ({fronts.length})
          </Badge>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          <Badge variant={pass === 'backs' ? 'default' : 'secondary'} className="text-xs font-bold">
            2. Backs ({backs.length}/{fronts.length})
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={autoSnap ? 'default' : 'outline'}
            onClick={() => setAutoSnap((v) => !v)}
            className="h-8 text-xs font-bold"
          >
            {autoSnap ? 'Auto-Snap: ON' : 'Auto-Snap: OFF'}
          </Button>
          {stageBox && (
            <Button type="button" size="sm" variant="outline" onClick={handleRecalibrate} className="h-8 text-xs">
              <Unlock className="h-3.5 w-3.5 mr-1" />
              Recalibrate
            </Button>
          )}
          {savedDraftIds.length > 0 && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setReviewing(true)} className="h-8 text-xs">
              Review saved ({savedDraftIds.length})
            </Button>
          )}
        </div>
      </div>

      {/* Live Camera Stage */}
      <div className="rounded-2xl border border-border bg-slate-950 p-3 sm:p-4 space-y-3 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {!stageBox ? (
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <Crosshair className="h-4 w-4" />
              {!tapFirst
                ? 'Step 1: Place a test card on the mat & tap its TOP-LEFT corner'
                : 'Step 2: Now tap the BOTTOM-RIGHT corner of the card'}
            </div>
          ) : (
            <div className="flex items-center gap-2 font-bold text-emerald-400">
              <Lock className="h-4 w-4" />
              <span>
                Stage Locked ·{' '}
                {pass === 'fronts'
                  ? `Scanning Front #${fronts.length + 1}`
                  : backs.length < fronts.length
                  ? `Scanning Back #${backs.length + 1} of ${fronts.length}`
                  : 'All backs captured!'}
              </span>
            </div>
          )}

          {stageBox && autoSnap && (
            <Badge variant="outline" className="border-white/25 text-white text-[10px]">
              {motionStatus === 'settling'
                ? 'Card settling...'
                : motionStatus === 'snapped'
                ? 'Snapped!'
                : 'Swap card to auto-snap'}
            </Badge>
          )}
        </div>

        {cameraError ? (
          <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-6 text-sm text-rose-100 text-center">
            {cameraError}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[1fr_180px] gap-3 items-start">
            <div
              onClick={handleVideoTap}
              className={`relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-black border border-white/15 select-none ${
                !stageBox ? 'cursor-crosshair' : ''
              }`}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-contain"
              />

              {/* First calibration tap marker */}
              {tapFirst && !stageBox && (
                <div
                  style={{ left: `${tapFirst.x * 100}%`, top: `${tapFirst.y * 100}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-amber-400 bg-amber-400/30 pointer-events-none"
                />
              )}

              {/* Locked Stage Crop Box */}
              {stageBox && (
                <div
                  style={{
                    left: `${stageBox.x * 100}%`,
                    top: `${stageBox.y * 100}%`,
                    width: `${stageBox.width * 100}%`,
                    height: `${stageBox.height * 100}%`,
                  }}
                  className={`absolute border-2 rounded-md pointer-events-none transition-colors ${
                    flash
                      ? 'border-white bg-white/25'
                      : motionStatus === 'settling'
                      ? 'border-amber-400 bg-amber-400/10'
                      : 'border-emerald-400'
                  }`}
                />
              )}
            </div>

            {/* Side Reference Panel (during Backs pass, shows which Front is next!) */}
            <div className="rounded-xl border border-white/15 bg-white/5 p-3 space-y-2 text-center">
              {nextExpectedFrontIndex !== null && fronts[nextExpectedFrontIndex] ? (
                <>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    Next Back Matches Front #{nextExpectedFrontIndex + 1}
                  </div>
                  <img
                    src={fronts[nextExpectedFrontIndex].previewUrl}
                    alt={`Front ${nextExpectedFrontIndex + 1}`}
                    className="w-full aspect-[5/7] object-contain rounded-lg bg-black border border-white/15"
                  />
                </>
              ) : (
                <div className="py-6 text-xs text-slate-400 space-y-1">
                  <div className="font-bold text-slate-200">
                    {pass === 'fronts' ? 'Fronts Pass' : 'Stack Complete'}
                  </div>
                  <p>
                    {pass === 'fronts'
                      ? 'Swap cards through the locked box. When done, flip the stack to scan backs.'
                      : 'All fronts have matching backs. Ready to save!'}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={snapCurrentStage}
              disabled={!stageBox || saving || (pass === 'backs' && backs.length >= fronts.length)}
              className="font-bold"
            >
              <Camera className="h-4 w-4 mr-1.5" />
              Snap {pass === 'fronts' ? `Front #${fronts.length + 1}` : `Back #${backs.length + 1}`}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-white hover:bg-white/10"
              onClick={handleUndoLast}
              disabled={(pass === 'fronts' ? fronts.length : backs.length) === 0}
            >
              <Undo2 className="h-4 w-4 mr-1" />
              Undo
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pass === 'fronts' && fronts.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="font-bold"
                onClick={() => setPass('backs')}
              >
                Flip Stack → Scan Backs ({fronts.length})
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            )}
            {pass === 'backs' && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-white hover:bg-white/10"
                  onClick={() => setPass('fronts')}
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />
                  More Fronts
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={reverseBacks ? 'default' : 'outline'}
                  className={reverseBacks ? 'font-bold' : 'bg-transparent text-white border-white/30 hover:bg-white/10'}
                  onClick={() => setReverseBacks((v) => !v)}
                  title="Use this if you flipped the whole stack over so the last front is now on top"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5 mr-1.5" />
                  {reverseBacks ? 'Backs Reversed (N→1)' : 'Backs Order (1→N)'}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Paired Stack Preview */}
      {pairs.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">
              Paired Stack ({pairs.length} card{pairs.length === 1 ? '' : 's'})
            </h2>
            <Button type="button" onClick={handleSaveAll} disabled={saving} className="font-bold">
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Upload className="h-4 w-4 mr-2" />
              )}
              Save All {pairs.length} Draft{pairs.length === 1 ? '' : 's'} &amp; Run AI
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {pairs.map((p) => (
              <div key={p.index} className="rounded-xl border border-border bg-card p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span>Card #{p.index}</span>
                  {p.back ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Front only</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <img
                    src={p.front.previewUrl}
                    alt={`Card ${p.index} front`}
                    className="w-full aspect-[5/7] object-contain rounded bg-black border border-border"
                  />
                  {p.back ? (
                    <img
                      src={p.back.previewUrl}
                      alt={`Card ${p.index} back`}
                      className="w-full aspect-[5/7] object-contain rounded bg-black border border-border"
                    />
                  ) : (
                    <div className="w-full aspect-[5/7] rounded border border-dashed border-border bg-muted/40 flex items-center justify-center text-[9px] text-muted-foreground">
                      Back #{p.index}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
