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
import { openHiResCamera } from '@/lib/autocard/hires-capture';
import { tapToFocus } from '@/lib/autocard/capture-feedback';
import { coverMap, viewToVideo } from '@/lib/autocard/viewport-map';
import { detectCardInRoi } from '@/lib/autocard/frame-analysis';
import { warpQuad } from '@/lib/autocard/warp';
import { loadCalibratedMat } from '@/lib/autocard/mat-calibration';
import {
  buildStageBoxFromTwoTaps,
  centeredCardStageBox,
  clearStageBox,
  fitStageBoxToCardAspect,
  framePixelDiff,
  loadStageBox,
  pairFrontsAndBacks,
  saveStageBox,
  STANDARD_CARD_ASPECT,
  type NormPoint,
  type StageBox,
} from '@/lib/autocard/lock-stage';
import DraftReviewGrid from '@/components/bulk/DraftReviewGrid';

interface CapturedSide {
  blob: Blob;
  previewUrl: string;
}

type PassMode = 'fronts' | 'backs';
type BoothView = 'portrait' | 'wide';
type StagePresetSize = 'compact' | 'standard' | 'large';

const PRESET_FILL: Record<StagePresetSize, number> = {
  compact: 0.62,
  standard: 0.78,
  large: 0.9,
};

const TARGET_OUT_WIDTH = 1000;
const TARGET_OUT_HEIGHT = Math.round(TARGET_OUT_WIDTH / STANDARD_CARD_ASPECT); // 1400 (5:7)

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
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const motionPhaseRef = useRef<'armed' | 'settling'>('armed');
  const stillFramesRef = useRef(0);
  const lastSnapAtRef = useRef(0);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [cameraReady, setCameraReady] = useState(false);

  const [boothView, setBoothView] = useState<BoothView>('portrait');
  const [presetSize, setPresetSize] = useState<StagePresetSize>('standard');
  const [calibratingTwoTap, setCalibratingTwoTap] = useState(false);
  const [stageBox, setStageBox] = useState<StageBox | null>(null);
  const [tapFirst, setTapFirst] = useState<NormPoint | null>(null);
  const [autoSnap, setAutoSnap] = useState(true);
  const [autoStraighten, setAutoStraighten] = useState(true);
  const [motionStatus, setMotionStatus] = useState<'waiting' | 'settling' | 'snapped'>('waiting');
  const [flash, setFlash] = useState(false);

  const [pass, setPass] = useState<PassMode>('fronts');
  const [fronts, setFronts] = useState<CapturedSide[]>([]);
  const [backs, setBacks] = useState<CapturedSide[]>([]);
  const frontsRef = useRef(fronts);
  const backsRef = useRef(backs);
  frontsRef.current = fronts;
  backsRef.current = backs;
  const [reverseBacks, setReverseBacks] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedDraftIds, setSavedDraftIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);

  const viewportAspect = boothView === 'portrait' ? 3 / 4 : 4 / 3;

  // Start hi-res rear camera (4K -> 1440p -> 1080p with continuous autofocus)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stream = await openHiResCamera();
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        trackRef.current = stream.getVideoTracks()[0] ?? null;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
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

  // Only revoke remaining preview URLs when leaving the page (never when adding new cards!)
  useEffect(() => {
    return () => {
      frontsRef.current.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      backsRef.current.forEach((b) => URL.revokeObjectURL(b.previewUrl));
    };
  }, []);

  // Sync or initialize a true 5:7 card stage once video dimensions are known
  const applyPresetStage = useCallback(
    (w: number, h: number, view: BoothView, size: StagePresetSize) => {
      const box = centeredCardStageBox(w, h, view === 'portrait' ? 3 / 4 : 4 / 3, PRESET_FILL[size]);
      setStageBox(box);
      saveStageBox(window.localStorage, box);
      setCalibratingTwoTap(false);
      setTapFirst(null);
    },
    []
  );

  const onVideoMetadata = useCallback(
    (v: HTMLVideoElement) => {
      if (v.videoWidth <= 0 || v.videoHeight <= 0) return;
      const w = v.videoWidth;
      const h = v.videoHeight;
      setVideoDims({ w, h });
      setCameraReady(true);

      const saved = loadStageBox(window.localStorage);
      if (saved) {
        // Ensure saved box always matches 5:7 card proportions on this camera sensor
        const fitted = fitStageBoxToCardAspect(saved, w, h);
        setStageBox(fitted);
      } else {
        const initial = centeredCardStageBox(w, h, viewportAspect, PRESET_FILL[presetSize]);
        setStageBox(initial);
        saveStageBox(window.localStorage, initial);
      }
    },
    [presetSize, viewportAspect]
  );

  const snapCurrentStage = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !stageBox || v.videoWidth <= 0 || v.videoHeight <= 0 || calibratingTwoTap) return;

    const now = Date.now();
    if (now - lastSnapAtRef.current < 900) return;
    lastSnapAtRef.current = now;

    if (pass === 'backs' && backs.length >= fronts.length) return;

    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const sx = Math.max(0, Math.round(stageBox.x * vw));
    const sy = Math.max(0, Math.round(stageBox.y * vh));
    const sw = Math.max(32, Math.min(vw - sx, Math.round(stageBox.width * vw)));
    const sh = Math.max(32, Math.min(vh - sy, Math.round(stageBox.height * vh)));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = TARGET_OUT_WIDTH;
    outCanvas.height = TARGET_OUT_HEIGHT;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return;

    let straightened = false;
    if (autoStraighten) {
      try {
        // Sample full-res region with a small 10% margin so tilted corners are never clipped
        const padX = Math.round(sw * 0.1);
        const padY = Math.round(sh * 0.1);
        const rx0 = Math.max(0, sx - padX);
        const ry0 = Math.max(0, sy - padY);
        const rx1 = Math.min(vw, sx + sw + padX);
        const ry1 = Math.min(vh, sy + sh + padY);
        const rw = rx1 - rx0;
        const rh = ry1 - ry0;

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = rw;
        srcCanvas.height = rh;
        const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
        if (srcCtx) {
          srcCtx.drawImage(v, rx0, ry0, rw, rh, 0, 0, rw, rh);
          const rgba = srcCtx.getImageData(0, 0, rw, rh).data;
          const savedMat = loadCalibratedMat(window.localStorage);
          const bg = savedMat?.background ?? 'auto';
          const matHint = savedMat && savedMat.isUniform !== false
            ? { r: savedMat.r, g: savedMat.g, b: savedMat.b, threshold: savedMat.threshold, maskMode: savedMat.maskMode }
            : null;
          const det = detectCardInRoi(rgba, rw, rh, bg, 'none', null, undefined, matHint);
          if (det.quad && !det.clipped && det.fill > 0.25) {
            const warped = warpQuad(rgba, rw, rh, det.quad, TARGET_OUT_WIDTH, TARGET_OUT_HEIGHT);
            const imgData = outCtx.createImageData(TARGET_OUT_WIDTH, TARGET_OUT_HEIGHT);
            imgData.data.set(warped);
            outCtx.putImageData(imgData, 0, 0);
            straightened = true;
          }
        }
      } catch {
        straightened = false;
      }
    }

    if (!straightened) {
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      outCtx.drawImage(v, sx, sy, sw, sh, 0, 0, TARGET_OUT_WIDTH, TARGET_OUT_HEIGHT);
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      outCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.93)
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
  }, [stageBox, calibratingTwoTap, pass, backs.length, fronts.length, autoStraighten]);

  // Hands-free motion-settle loop when Stage is locked and Auto-Snap is ON
  useEffect(() => {
    if (!stageBox || calibratingTwoTap || !autoSnap || reviewing || saving) return;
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
  }, [stageBox, calibratingTwoTap, autoSnap, reviewing, saving, pass, backs.length, fronts.length, snapCurrentStage]);

  // Handle 2-tap corner calibration (mapped accurately through object-cover into raw video pixels!)
  // or tap-to-focus when already locked
  const handleVideoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const vw = videoDims.w;
    const vh = videoDims.h;
    const map = coverMap(rect.width, rect.height, vw, vh);
    const vidPt = viewToVideo(map, {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
    const normPt: NormPoint = {
      x: Math.max(0, Math.min(1, vidPt.x / vw)),
      y: Math.max(0, Math.min(1, vidPt.y / vh)),
    };

    if (!calibratingTwoTap && stageBox) {
      void tapToFocus(trackRef.current, normPt.x, normPt.y);
      return;
    }

    if (!tapFirst) {
      setTapFirst(normPt);
    } else {
      const rawBox = buildStageBoxFromTwoTaps(tapFirst, normPt, 0.03);
      const cardBox = fitStageBoxToCardAspect(rawBox, vw, vh);
      setStageBox(cardBox);
      saveStageBox(window.localStorage, cardBox);
      setTapFirst(null);
      setCalibratingTwoTap(false);
      toast({
        title: '5×7 Stage Locked',
        description: 'Swap cards in place — Auto-Snap will capture and straighten each card once it settles.',
      });
    }
  };

  const handleStartTwoTap = () => {
    clearStageBox(window.localStorage);
    setTapFirst(null);
    setCalibratingTwoTap(true);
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

  const vw = videoDims.w;
  const vh = videoDims.h;
  const strokeW = Math.max(2, Math.round(Math.min(vw, vh) * 0.004));
  const cornerLen = Math.max(18, Math.round(Math.min(vw, vh) * 0.035));

  return (
    <div className="space-y-4">
      {/* Top Bar: Pass Indicator + Perspective + Stage Size + Auto-Snap */}
      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={pass === 'fronts' ? 'default' : 'secondary'} className="text-xs font-bold">
            1. Fronts ({fronts.length})
          </Badge>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          <Badge variant={pass === 'backs' ? 'default' : 'secondary'} className="text-xs font-bold">
            2. Backs ({backs.length}/{fronts.length})
          </Badge>

          {/* Perspective toggle: Full-bleed Card Booth (3:4) vs Wide Table (4:3) */}
          <div className="flex items-center gap-0.5 rounded-lg border border-border p-0.5 text-[11px]" role="group" aria-label="Camera perspective">
            {([
              ['portrait', 'Card Booth (3:4)'],
              ['wide', 'Wide Table (4:3)'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setBoothView(val);
                  applyPresetStage(vw, vh, val, presetSize);
                }}
                className={`rounded-md px-2 py-1 font-bold transition-colors ${
                  boothView === val ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* 1-tap 5:7 stage size presets */}
          <div className="flex items-center gap-0.5 rounded-lg border border-border p-0.5 text-[11px]" role="group" aria-label="Card frame size">
            {([
              ['compact', 'S'],
              ['standard', 'M'],
              ['large', 'L'],
            ] as const).map(([sz, label]) => (
              <button
                key={sz}
                type="button"
                title={`5:7 card guide size (${sz})`}
                onClick={() => {
                  setPresetSize(sz);
                  applyPresetStage(vw, vh, boothView, sz);
                }}
                className={`rounded-md px-2 py-1 font-bold transition-colors ${
                  !calibratingTwoTap && presetSize === sz
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={autoSnap ? 'default' : 'outline'}
            onClick={() => setAutoSnap((v) => !v)}
            className="h-8 text-xs font-bold"
          >
            {autoSnap ? 'Auto-Snap: ON' : 'Auto-Snap: OFF'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={autoStraighten ? 'default' : 'outline'}
            onClick={() => setAutoStraighten((v) => !v)}
            className="h-8 text-xs font-bold"
          >
            {autoStraighten ? 'Straighten: ON' : 'Straighten: OFF'}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={handleStartTwoTap} className="h-8 text-xs">
            <Unlock className="h-3.5 w-3.5 mr-1" />
            2-Tap Position
          </Button>
          {savedDraftIds.length > 0 && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setReviewing(true)} className="h-8 text-xs">
              Review ({savedDraftIds.length})
            </Button>
          )}
        </div>
      </div>

      {/* Live Camera Stage */}
      <div className="rounded-2xl border border-border bg-slate-950 p-3 sm:p-4 space-y-3 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {calibratingTwoTap ? (
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <Crosshair className="h-4 w-4" />
              {!tapFirst
                ? 'Step 1: Place a test card on the mat & tap its TOP-LEFT corner'
                : 'Step 2: Now tap the BOTTOM-RIGHT corner (locks to 5×7 card shape)'}
            </div>
          ) : (
            <div className="flex items-center gap-2 font-bold text-emerald-400">
              <Lock className="h-4 w-4" />
              <span>
                5×7 Stage Locked ·{' '}
                {pass === 'fronts'
                  ? `Scanning Front #${fronts.length + 1}`
                  : backs.length < fronts.length
                  ? `Scanning Back #${backs.length + 1} of ${fronts.length}`
                  : 'All backs captured!'}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2">
            {cameraReady && (
              <span className="text-[10px] text-slate-400 font-mono">
                {vw}×{vh}px
              </span>
            )}
            {stageBox && !calibratingTwoTap && autoSnap && (
              <Badge variant="outline" className="border-white/25 text-white text-[10px]">
                {motionStatus === 'settling'
                  ? 'Card settling...'
                  : motionStatus === 'snapped'
                  ? 'Snapped!'
                  : 'Swap card to auto-snap'}
              </Badge>
            )}
          </div>
        </div>

        {cameraError ? (
          <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-6 text-sm text-rose-100 text-center">
            {cameraError}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[1fr_190px] gap-3 items-start">
            <div
              onClick={handleVideoTap}
              style={{
                aspectRatio: boothView === 'portrait' ? '3 / 4' : '4 / 3',
                maxHeight: '72vh',
                width: boothView === 'portrait' ? 'min(100%, calc(72vh * 3 / 4))' : 'min(100%, calc(72vh * 4 / 3))',
              }}
              className={`relative mx-auto rounded-xl overflow-hidden bg-slate-900 border border-white/15 select-none ${
                calibratingTwoTap ? 'cursor-crosshair' : 'cursor-pointer'
              }`}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => onVideoMetadata(e.currentTarget)}
                onResize={(e) => onVideoMetadata(e.currentTarget)}
                className="absolute inset-0 w-full h-full object-cover"
              />

              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-white/80 gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Opening hi-res camera…
                </div>
              )}

              {/* SVG overlay using preserveAspectRatio="xMidYMid slice" — matches <video> object-cover 1:1 */}
              <svg
                viewBox={`0 0 ${vw} ${vh}`}
                preserveAspectRatio="xMidYMid slice"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-hidden="true"
              >
                {tapFirst && calibratingTwoTap && (
                  <circle
                    cx={tapFirst.x * vw}
                    cy={tapFirst.y * vh}
                    r={Math.max(10, Math.round(Math.min(vw, vh) * 0.015))}
                    fill="rgba(251,191,36,0.35)"
                    stroke="#fbbf24"
                    strokeWidth={strokeW}
                  />
                )}

                {stageBox && !calibratingTwoTap && (() => {
                  const rx = stageBox.x * vw;
                  const ry = stageBox.y * vh;
                  const rw = stageBox.width * vw;
                  const rh = stageBox.height * vh;
                  const col = flash ? '#ffffff' : motionStatus === 'settling' ? '#fbbf24' : '#34d399';
                  return (
                    <g>
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        rx={Math.round(rw * 0.04)}
                        fill={flash ? 'rgba(255,255,255,0.22)' : motionStatus === 'settling' ? 'rgba(251,191,36,0.08)' : 'none'}
                        stroke={col}
                        strokeOpacity={0.75}
                        strokeWidth={strokeW}
                        strokeDasharray={`${strokeW * 3} ${strokeW * 2.5}`}
                      />
                      <path d={`M${rx},${ry + cornerLen} L${rx},${ry} L${rx + cornerLen},${ry}`} fill="none" stroke={col} strokeWidth={strokeW * 1.6} strokeLinecap="round" />
                      <path d={`M${rx + rw - cornerLen},${ry} L${rx + rw},${ry} L${rx + rw},${ry + cornerLen}`} fill="none" stroke={col} strokeWidth={strokeW * 1.6} strokeLinecap="round" />
                      <path d={`M${rx},${ry + rh - cornerLen} L${rx},${ry + rh} L${rx + cornerLen},${ry + rh}`} fill="none" stroke={col} strokeWidth={strokeW * 1.6} strokeLinecap="round" />
                      <path d={`M${rx + rw - cornerLen},${ry + rh} L${rx + rw},${ry + rh} L${rx + rw},${ry + rh - cornerLen}`} fill="none" stroke={col} strokeWidth={strokeW * 1.6} strokeLinecap="round" />
                    </g>
                  );
                })()}
              </svg>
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
                    className="w-full aspect-[5/7] object-cover rounded-lg bg-slate-900 border border-white/15"
                  />
                </>
              ) : (
                <div className="py-6 text-xs text-slate-400 space-y-1.5">
                  <div className="font-bold text-slate-200">
                    {pass === 'fronts' ? 'Fronts Pass' : 'Stack Complete'}
                  </div>
                  <p>
                    {pass === 'fronts'
                      ? 'Place each card inside the 5×7 guide (tap S / M / L to match your stand height). When done, flip the stack to scan backs.'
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
              disabled={!stageBox || calibratingTwoTap || saving || (pass === 'backs' && backs.length >= fronts.length)}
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
                    className="w-full aspect-[5/7] object-cover rounded bg-muted border border-border"
                  />
                  {p.back ? (
                    <img
                      src={p.back.previewUrl}
                      alt={`Card ${p.index} back`}
                      className="w-full aspect-[5/7] object-cover rounded bg-muted border border-border"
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
