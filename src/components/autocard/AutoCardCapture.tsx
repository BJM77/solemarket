'use client';

import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { laplacianVariance, toGray, type Background } from '@/lib/autocard/detect';
import { CaptureGate, gateConfigFor, type GateState } from '@/lib/autocard/gate';
import { CARD_ASPECT, type Quad } from '@/lib/autocard/geometry';
import { scaleQuad, warpQuad } from '@/lib/autocard/warp';
import { GlareHint } from '@/lib/autocard/lighting';
import { blobToAiDataUri, encodeJpeg, encodeRaw, grabStill, isLowRes, matReferencedColour, measureFrame, openHiResCamera, pickBest, releaseCanvas, sampleMat, type FrameMetrics } from '@/lib/autocard/hires-capture';
import { locateCard } from '@/lib/autocard/pipeline';
import { rectifyCard } from '@/lib/autocard/rectify';
import { borderBandOk, cardSignature, DEFAULT_SHAPE, isClipped, shapeCheck, signatureDistance, SAME_FACE_DISTANCE, type CardSignature } from '@/lib/autocard/validate';
import { uploadCaptureOriginals, uploadImages } from '@/lib/firebase/storage';
import { saveDraftListing } from '@/app/actions/seller/sell';
import { identifyCardForEbay } from '@/ai/flows/identify-card-autocard';
import { ebaySoldUrl } from '@/lib/autocard/ebay';
import { buildDraftFields } from '@/lib/autocard/draft';
import { handleStaleDeploy, isStaleServerActionError } from '@/lib/stale-deploy';
import { saveAutocardCaptures, loadAutocardCaptures, clearAutocardCaptures } from '@/lib/autocard/capture-persist';
import type { IdentifyCardResult } from '@/ai/flows/identify-card-autocard';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { GuidanceSmoother, tiltCaption, type Dir, type Guidance, type Zoom } from '@/lib/autocard/guidance';
import { loadSleeve, saveSleeve, SLEEVES, type Sleeve } from '@/lib/autocard/sleeve';
import { QuadSmoother } from '@/lib/autocard/smooth';
import { CornerLock, shouldAutoCapture, type CornerLockState } from '@/lib/autocard/corner-lock';
import { CAPTURE_H_MM, CAPTURE_W_MM, expandQuad } from '@/lib/autocard/capture-frame';
import { coverMap, viewToVideo } from '@/lib/autocard/viewport-map';
import { DetectClient } from '@/lib/autocard/detect-client';
import { GUIDE_PROMPT, guideQuads, guideRoi, guideState } from '@/lib/autocard/ghost-guide';
import { detectCardInRoi } from '@/lib/autocard/frame-analysis';
import { CORNER_BLUR_MESSAGE, cornerSharpness } from '@/lib/autocard/corner-sharpness';
import { cardSharpness, manualShotIssue, MANUAL_OVERRIDE_MS } from '@/lib/autocard/quality';
import { armCaption, armKey, CaptureArming, DEFAULT_CAPTURE_SETTINGS, loadCaptureSettings, saveCaptureSettings, SETTLE_OPTIONS_MS, type ArmState, type CaptureMode, type CaptureSettings } from '@/lib/autocard/arming';
import { FLASH_MS, loadMuted, saveMuted, ShutterSound, tapToFocus, vibrate } from '@/lib/autocard/capture-feedback';
import { applyZoom, loadZoom, saveZoom, ZOOM_HINT, zoomSupport, type ZoomLevel, type ZoomRange } from '@/lib/autocard/camera-zoom';
import { PhotoBoothSetupHelper } from './PhotoBoothSetupHelper';
import { clearCalibratedMat, loadCalibratedMat, sampleEmptyMatFromRgba, saveCalibratedMat, type CalibratedMat } from '@/lib/autocard/mat-calibration';

type Side = 'front' | 'back';
const ANALYSIS_W = 320;
const FRAME_INTERVAL_MS = 100; // ~10 fps detection
const SHARPNESS_W = 640;        // common scale for comparing burst frames
const MAX_FULL_SIDE = 4096;     // cap full-res processing on huge photos (keeps 4K video frames native)
const BURST_FRAMES = 3;
const NO_CARD_HINT_MS = 6000;   // show the "can't see the card" tip after this long
export const NO_CARD_HINT = "Can't find a card. Use a plain surface that contrasts with the card's border, or tap Take photo.";

type Frame = { canvas: HTMLCanvasElement; w: number; h: number; isPhoto: boolean };
type Picked = { f: Frame; sharp: number; quad: Quad | null; clipped: boolean; sw: number; sh: number; g: Uint8Array; metrics: FrameMetrics };
/** `raw` resolves to the untouched full-res still (JPEG), or null if it could not be encoded. */
type Shot = { blob: Blob; url: string; raw?: Promise<Blob | null> };
/** Original full-res stills handed on with a pair, uploaded next to the listing images. */
export type PairOriginals = { front?: Promise<Blob | null>; back?: Promise<Blob | null> };

function drawToCanvas(src: CanvasImageSource, sw: number, sh: number, maxSide = MAX_FULL_SIDE): Frame {
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(src, 0, 0, w, h);
  return { canvas, w, h, isPhoto: false };
}

/** Sharpness (variance of Laplacian) over the card only, measured at a common 640px scale. */
function frameSharpness(f: Frame, bg: Background, sleeve: Sleeve): { sharp: number; quad: Quad | null; clipped: boolean; sw: number; sh: number; g: Uint8Array } {
  const sw = SHARPNESS_W, sh = Math.round((SHARPNESS_W * f.h) / f.w);
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(f.canvas, 0, 0, sw, sh);
  const rgba = ctx.getImageData(0, 0, sw, sh).data;
  const g = toGray(rgba, sw, sh);
  // Only look inside the on-screen guide (same relative position in every frame).
  const d = detectCardInRoi(rgba, sw, sh, bg, sleeve, guideRoi(sw, sh, sleeve), g);
  const q = d.quad;
  // Inside the card quad only: a sharp table next to a soft card must not pass.
  const sharp = q ? cardSharpness(g, sw, sh, q).overall : laplacianVariance(g, sw, sh);
  return { sharp, quad: q, clipped: !!d.clipped, sw, sh, g };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Centre crop at card aspect, used by the manual shutter when no card is detected. */
function centreQuad(w: number, h: number): Quad {
  let ch = h * 0.8, cw = ch * CARD_ASPECT;
  if (cw > w * 0.8) { cw = w * 0.8; ch = cw / CARD_ASPECT; }
  const x0 = (w - cw) / 2, y0 = (h - ch) / 2;
  return [{ x: x0, y: y0 }, { x: x0 + cw, y: y0 }, { x: x0 + cw, y: y0 + ch }, { x: x0, y: y0 + ch }];
}

const ARROW_POS: Record<Dir, { x: number; y: number; rot: number }> = {
  up: { x: 50, y: 20, rot: 0 }, right: { x: 80, y: 50, rot: 90 }, down: { x: 50, y: 80, rot: 180 }, left: { x: 20, y: 50, rot: 270 },
};
// Chunky joystick arrow pointing up, centred on (0,0).
const ARROW_PATH = 'M0,-10 L10,1 L4.5,1 L4.5,9 L-4.5,9 L-4.5,1 L-10,1 Z';
// Small corner arrow at the top-left, head pointing OUT toward the corner (rotated for the others).
const CORNER_OUT = 'M-4,-4 L3,-4 M-4,-4 L-4,3 M-4,-4 L3,3';

/**
 * Semi-transparent D-pad over the live camera: arrows say which way to move the phone,
 * a bold "T" on an arrow means tip that side of the phone down (see guidance.ts for the
 * mapping), corner chevrons mean move closer (pointing in) or back (pointing out), and a
 * green ring with a tick means everything lines up and capture is about to fire.
 */
function GuidanceOverlay({ guidance, zoom, holding, progress, glare }: { guidance: Guidance | null; zoom: Zoom; holding: boolean; progress: number; glare: boolean }) {
  const lit = (d: Dir) => !holding && !!guidance && (guidance.move.includes(d) || guidance.tilt.includes(d));
  const isTilt = (d: Dir) => !holding && !!guidance?.tilt.includes(d);
  const z = holding ? null : zoom;
  const R = 9, C = 2 * Math.PI * R;
  return (
    <svg className="absolute inset-0 h-full w-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden data-testid="autocard-joystick">
      <defs>
        <filter id="ac-shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0.6" stdDeviation="0.8" floodColor="#000" floodOpacity="0.45" /></filter>
      </defs>
      {(Object.keys(ARROW_POS) as Dir[]).map((d) => {
        const p = ARROW_POS[d], on = lit(d);
        return (
          <g key={d} transform={`translate(${p.x} ${p.y})`} opacity={on ? 0.45 : 0.12} filter="url(#ac-shadow)" data-testid={`autocard-arrow-${d}`} data-active={on ? (isTilt(d) ? 'tilt' : 'move') : 'off'}>
            <g>
              <path d={ARROW_PATH} transform={`rotate(${p.rot})`} fill="#fff" />
              {on && isTilt(d) && (
                <text x="0" y="3.2" textAnchor="middle" fontSize="9" fontWeight="900" fill="#111" fillOpacity="0.9" style={{ fontFamily: 'system-ui, sans-serif' }}>T</text>
              )}
            </g>
          </g>
        );
      })}
      {/* Closer (corner arrows point in) / move back (corner arrows point out) */}
      {z && [0, 90, 180, 270].map((rot) => (
        <g key={rot} transform={`translate(50 50) rotate(${rot}) translate(-33 -33)`} opacity={0.5} filter="url(#ac-shadow)" data-testid={`autocard-zoom-${z}`}>
          <g className="motion-safe:animate-pulse">
            <path d={CORNER_OUT} transform={z === 'closer' ? 'rotate(180)' : undefined} stroke="#fff" strokeWidth={2.2} strokeLinecap="round" fill="none" />
          </g>
        </g>
      ))}
      {/* Glare: angled phone with light rays bouncing off it = tilt away from the light */}
      {glare && (
        <g transform="translate(83 17)" opacity={0.85} filter="url(#ac-shadow)" data-testid="autocard-glare-hint">
          <g className="motion-safe:animate-pulse">
            <circle cx="0" cy="0" r="10" fill="#000" fillOpacity={0.35} />
            <g transform="rotate(-25)">
              <rect x="-3.6" y="-6.5" width="7.2" height="13" rx="1.6" fill="none" stroke="#fff" strokeWidth={1.4} />
              <line x1="-1.2" y1="4.6" x2="1.2" y2="4.6" stroke="#fff" strokeWidth={0.9} strokeLinecap="round" />
            </g>
            <path d="M4.5,-7.5 L7.5,-9.5 M5.8,-4.6 L9,-5.2 M3,-9.4 L4.4,-12" stroke="#facc15" strokeWidth={1.2} strokeLinecap="round" />
            <path d="M-8,6 A9,9 0 0 1 -6,-2" fill="none" stroke="#fff" strokeWidth={1} strokeLinecap="round" />
            <path d="M-6,-2 L-7.9,-1.4 M-6,-2 L-5.4,-0.1" stroke="#fff" strokeWidth={1} strokeLinecap="round" />
          </g>
        </g>
      )}
      {/* Centre: faint ring normally, green ring + tick (with hold progress) when aligned */}
      {holding ? (
        <g filter="url(#ac-shadow)" data-testid="autocard-aligned">
          <circle cx="50" cy="50" r={R} fill="#22c55e" fillOpacity={0.25} stroke="#22c55e" strokeOpacity={0.5} strokeWidth={1.5} />
          <circle cx="50" cy="50" r={R} fill="none" stroke="#22c55e" strokeWidth={2} strokeDasharray={`${C * Math.max(0.02, progress)} ${C}`} transform="rotate(-90 50 50)" className="motion-safe:transition-all" />
          <path d="M45.5,50.5 L49,54 L55,46.5" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      ) : (
        <circle cx="50" cy="50" r={R * 0.6} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={1.2} filter="url(#ac-shadow)" />
      )}
    </svg>
  );
}

const TIMER_PRESETS_MS = [3000, 5000, 8000] as const;

export default function AutoCardCapture({
  rapid = false,
  onPair,
  dest,
  onDestChange,
  topBarActions,
}: {
  rapid?: boolean;
  onPair?: (front: Blob, back: Blob, originals?: PairOriginals) => void;
  dest?: 'listing' | 'collection';
  onDestChange?: (dest: 'listing' | 'collection') => void;
  topBarActions?: ReactNode;
} = {}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const analysisRef = useRef<HTMLCanvasElement | null>(null);
  const gateRef = useRef(new CaptureGate());
  // Corners are already EMA-smoothed (QuadSmoother), so the guidance smoother can be quicker.
  const guideRef = useRef(new GuidanceSmoother(0.6));
  const smoothRef = useRef(new QuadSmoother());
  // Steady on-screen lock: smoothed corners with hysteresis, so the outline never flashes.
  const lockRef = useRef(new CornerLock());
  const [lockState, setLockState] = useState<CornerLockState>(() => lockRef.current.state);
  const glareRef = useRef(new GlareHint());
  const [glareHint, setGlareHint] = useState(false);
  const [sleeve, setSleeveState] = useState<Sleeve>('none');
  // Pacing: Auto / Manual mode, pause between shots, Pause / Resume (see arming.ts).
  const [captureSettings, setCaptureSettings] = useState<CaptureSettings>(DEFAULT_CAPTURE_SETTINGS);
  const [showBoothSetup, setShowBoothSetup] = useState(false);
  const [paused, setPaused] = useState(false);
  const [showPacing, setShowPacing] = useState(false);
  const [customTimerOpen, setCustomTimerOpen] = useState(false);
  const [customTimerSec, setCustomTimerSec] = useState('');
  const [arm, setArm] = useState<ArmState>({ armed: true });
  const armingRef = useRef(new CaptureArming());
  const [zoomRange, setZoomRange] = useState<ZoomRange | null>(null);
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>(1);
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const frontSigRef = useRef<CardSignature | null>(null);
  const lastQuadRef = useRef<Quad | null>(null);
  const busyRef = useRef(false);
  /** Until this time a repeat manual tap keeps a shot the quality check flagged. */
  const manualOverrideRef = useRef(0);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [processing, setProcessing] = useState(false);
  const identityRef = useRef<{ key: string; res: Promise<IdentifyCardResult> } | null>(null);
  const [ebay, setEbay] = useState<{ open: boolean; busy: boolean; query: string; error?: string; identified?: string }>({ open: false, busy: false, query: '' });
  const [side, setSide] = useState<Side>('front');
  const [shots, setShots] = useState<Partial<Record<Side, Shot>>>({});
  const [quad, setQuad] = useState<Quad | null>(null);
  const [dims, setDims] = useState({ w: ANALYSIS_W, h: 427 });
  const [gate, setGate] = useState<GateState | null>(null);
  const [bg, setBg] = useState<Background>('auto');
  const [calibratedMat, setCalibratedMat] = useState<CalibratedMat | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const detectRef = useRef<DetectClient | null>(null);
  const soundRef = useRef<ShutterSound | null>(null);
  const [muted, setMuted] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [frozen, setFrozen] = useState<string | null>(null);
  const [cornerWarn, setCornerWarn] = useState<Side | null>(null);
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const done = !!shots.front && !!shots.back;

  // Camera lifecycle. The stream lives in a ref, separate from the <video> element, so it
  // can be re-attached whenever React gives us a new element, and restarted if the browser
  // ends it (iOS stops the camera when the app is backgrounded or the screen locks).
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraEpoch, setCameraEpoch] = useState(0);
  /** Put the live stream on the current <video> element (no-op when it is already there). */
  const attachStream = useCallback(() => {
    const v = videoRef.current, s = streamRef.current;
    if (!v || !s) return;
    if (v.srcObject !== s) v.srcObject = s;
    if (v.paused) void v.play().catch(() => {});
  }, []);
  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    streamRef.current = null; trackRef.current = null;
  }, []);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera not supported in this browser');
        // Highest resolution the phone allows (4K, 1440p, 1080p, then plain constraints).
        const stream = await openHiResCamera();
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        setCameraError(null);
        const track = stream.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        // The OS or browser can end the camera (another app took it, screen locked): restart it.
        if (track) track.onended = () => { if (!cancelled) setCameraEpoch((n) => n + 1); };
        const caps: any = track?.getCapabilities?.() ?? {};
        setTorchSupported(!!caps.torch);
        setTorchOn(false);
        // Zoom chip only where the browser exposes real zoom (hidden on most iPhones).
        const zr = zoomSupport(caps);
        setZoomRange(zr);
        if (zr) {
          const saved = loadZoom(window.localStorage);
          if (saved === 2) setZoomLevel((await applyZoom(track, 2, zr)) ? 2 : 1);
        }
        attachStream();
      } catch (e: any) {
        if (!cancelled) setCameraError(e?.message || 'Could not open the camera');
      }
    })();
    return () => { cancelled = true; stopCamera(); };
  }, [cameraEpoch, attachStream, stopCamera]);

  // Coming back to the tab: restart a camera the browser ended, or resume a paused preview.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const t = trackRef.current;
      if (!streamRef.current || !t || t.readyState === 'ended') setCameraEpoch((n) => n + 1);
      else attachStream();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [attachStream]);
  const [cameraStalled, setCameraStalled] = useState(false);
  const autoHealedRef = useRef(false);
  const restartCamera = useCallback(() => {
    stopCamera();
    setCameraError(null);
    setCameraStalled(false);
    setCameraEpoch((n) => n + 1);
  }, [stopCamera]);

  // Watchdog: while scanning, keep the stream on the <video> (self-heals a re-mounted or
  // paused element), attempt one automatic camera restart if frames stall, and surface
  // "Restart camera" if it still fails.
  useEffect(() => {
    if (done || cameraError) { setCameraStalled(false); return; }
    attachStream(); // straight away when a new card starts, not on the first tick
    let badSince: number | null = null;
    const id = window.setInterval(() => {
      attachStream();
      const v = videoRef.current;
      const live = !!v && !!v.srcObject && v.videoWidth > 0 && v.readyState >= 2;
      if (live) { badSince = null; autoHealedRef.current = false; setCameraStalled(false); return; }
      badSince ??= Date.now();
      const elapsed = Date.now() - badSince;
      if (elapsed > 3200 && !autoHealedRef.current) {
        autoHealedRef.current = true;
        badSince = Date.now();
        restartCamera();
        return;
      }
      if (elapsed > 4500) setCameraStalled(true);
    }, 1000);
    return () => window.clearInterval(id);
  }, [done, cameraError, attachStream, restartCamera]);

  // Sleeve setting: restore the last choice, and keep the gate in step with it.
  useEffect(() => { setSleeveState(loadSleeve(window.localStorage)); }, []);
  useEffect(() => {
    gateRef.current.setConfig(gateConfigFor(sleeve));
    smoothRef.current.reset(); lockRef.current.reset(); guideRef.current.reset(); glareRef.current.reset();
  }, [sleeve]);
  useEffect(() => {
    setMuted(loadMuted(window.localStorage));
    soundRef.current = new ShutterSound();
    detectRef.current = new DetectClient(() => new Worker(new URL('../../lib/autocard/detect.worker.ts', import.meta.url)));
    return () => { detectRef.current?.dispose(); detectRef.current = null; soundRef.current?.dispose(); soundRef.current = null; };
  }, []);
  /** iOS only plays Web Audio after a gesture: unlock on the first tap anywhere in AutoCard. */
  const unlockAudio = () => { if (!muted) soundRef.current?.unlock(); };
  const toggleMute = () => {
    const next = !muted; setMuted(next); saveMuted(window.localStorage, next);
    if (!next) soundRef.current?.unlock();
  };
  /** Shutter flash + click + haptics, and freeze the preview on the current frame for the burst. */
  const fireFeedback = () => {
    const v = videoRef.current;
    if (v?.videoWidth) {
      try {
        const c = document.createElement('canvas'); c.width = 480; c.height = Math.round((480 * v.videoHeight) / v.videoWidth);
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        setFrozen(c.toDataURL('image/jpeg', 0.7));
      } catch { /* ignore */ }
    }
    setFlashKey((k) => k + 1);
    if (!muted) soundRef.current?.play();
    vibrate();
  };
  const onViewfinderTap = (e: React.PointerEvent<HTMLDivElement>) => {
    unlockAudio();
    const r = e.currentTarget.getBoundingClientRect();
    const tapX = e.clientX - r.left;
    const tapY = e.clientY - r.top;

    // Map tap into analysis-frame coordinates to test against the on-screen guide.
    // Tapping outside the guide toggles Pause / Resume; tapping inside focuses the camera.
    const guideMap = coverMap(r.width, r.height, dims.w, dims.h);
    const gp = viewToVideo(guideMap, { x: tapX, y: tapY });
    const o = guideQuads(dims.w, dims.h, sleeve).outline;
    const outsideGuide = gp.x < o[0].x || gp.x > o[1].x || gp.y < o[0].y || gp.y > o[3].y;
    if (outsideGuide) {
      setPaused((p) => !p);
      return;
    }

    const v = videoRef.current;
    // The <video> is object-cover: map the tap into the raw camera frame before focusing.
    if (v?.videoWidth && v.videoHeight) {
      const m = coverMap(r.width, r.height, v.videoWidth, v.videoHeight);
      const p = viewToVideo(m, { x: tapX, y: tapY });
      void tapToFocus(trackRef.current, Math.min(1, Math.max(0, p.x / v.videoWidth)), Math.min(1, Math.max(0, p.y / v.videoHeight)));
    } else {
      void tapToFocus(trackRef.current, tapX / r.width, tapY / r.height);
    }
  };

  const setSleeve = (s: Sleeve) => { setSleeveState(s); saveSleeve(window.localStorage, s); };

  useEffect(() => {
    setCaptureSettings(loadCaptureSettings(window.localStorage));
    const savedMat = loadCalibratedMat(window.localStorage);
    if (savedMat) {
      setCalibratedMat(savedMat);
      setBg(savedMat.background);
    }
  }, []);

  const captureEmptyBackground = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.videoWidth <= 0 || v.videoHeight <= 0) {
      toast({ title: 'Camera not ready', description: 'Wait for the camera preview before sampling the background.', variant: 'destructive' });
      return;
    }
    const c = document.createElement('canvas');
    c.width = ANALYSIS_W;
    c.height = Math.max(1, Math.round((ANALYSIS_W * v.videoHeight) / v.videoWidth));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
    const mat = sampleEmptyMatFromRgba(rgba, c.width, c.height);
    if (!mat.isUniform) {
      toast({
        title: 'Surface not uniform',
        description: `Detected high colour spread (${mat.spread}). Clear any card or glare from the mat and sample again.`,
        variant: 'destructive',
      });
      return;
    }
    setCalibratedMat(mat);
    setBg(mat.background);
    saveCalibratedMat(window.localStorage, mat);
    gateRef.current.resetAll();
    toast({
      title: 'Background calibrated',
      description: `Sampled ${mat.hex} (${mat.maskMode}, ${mat.sampleCount} px) for cleaner edge alignment.`,
    });
  }, [toast]);

  const resetBackgroundCalibration = useCallback(() => {
    clearCalibratedMat(window.localStorage);
    setCalibratedMat(null);
    setBg('auto');
  }, []);
  useEffect(() => {
    armingRef.current.mode = captureSettings.mode;
    armingRef.current.settleMs = captureSettings.settleMs;
  }, [captureSettings]);
  useEffect(() => { armingRef.current.paused = paused; if (!paused) gateRef.current.resetAll(); }, [paused]);
  const updateCaptureSettings = (patch: Partial<CaptureSettings>) => setCaptureSettings((cur) => {
    const next = { ...cur, ...patch };
    saveCaptureSettings(window.localStorage, next);
    return next;
  });
  const setMode = (mode: CaptureMode) => { updateCaptureSettings({ mode }); if (mode === 'auto') armingRef.current.reset(); gateRef.current.resetAll(); };

  const chooseZoom = useCallback(async (level: ZoomLevel) => {
    if (!zoomRange) return;
    if (await applyZoom(trackRef.current, level, zoomRange)) {
      setZoomLevel(level); saveZoom(window.localStorage, level);
      gateRef.current.reset(); smoothRef.current.reset(); lockRef.current.reset(); guideRef.current.reset();
    } else if (level !== 1) {
      setZoomRange(null); setZoomLevel(1); // browser refused: hide the chip
    }
  }, [zoomRange]);

  // Restore front/back captures after a stale-deploy reload so the user need not rescan.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pending = await loadAutocardCaptures();
      if (!pending || cancelled) return;
      await clearAutocardCaptures();
      if (cancelled) return;
      const next: Partial<Record<Side, Shot>> = {};
      if (pending.front) next.front = { blob: pending.front, url: URL.createObjectURL(pending.front) };
      if (pending.back) next.back = { blob: pending.back, url: URL.createObjectURL(pending.back) };
      if (!next.front && !next.back) return;
      setShots(next);
      setSide(next.front && next.back ? 'back' : next.front ? 'back' : 'front');
      toast({ title: 'Photos restored', description: 'Kept your scans after the site update.' });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once on mount
  }, []);

  const toggleTorch = useCallback(async () => {
    const t = trackRef.current;
    if (!t) return;
    const next = !torchOn;
    try {
      await t.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }, [torchOn]);

  /**
   * Burst of video frames plus a full-res still (ImageCapture on Android, capped at 1.5s, else a
   * full-res video frame). Each frame is scored on a 640px copy (sharpness discounted by glare,
   * so glare thresholds match the live preview) as it arrives, and only the best full-res canvas
   * is kept: losers are released straight away to keep memory low on phones.
   */
  const grabBestFrame = useCallback(async (): Promise<Picked> => {
    const v = videoRef.current!;
    let best: Picked | null = null;
    const consider = (f: Frame) => {
      const m = frameSharpness(f, bg, sleeve);
      const metrics = measureFrame(m.g, m.sw, m.sh, m.quad);
      const cand: Picked = { f, ...m, metrics };
      if (!best || pickBest([best.metrics, metrics]) === 1) { if (best) releaseCanvas(best.f.canvas); best = cand; }
      else releaseCanvas(f.canvas);
    };
    const stillP = grabStill(v, trackRef.current, torchOn).then((st) => consider(st), () => {});
    for (let i = 0; i < BURST_FRAMES; i++) {
      consider(drawToCanvas(v, v.videoWidth, v.videoHeight));
      if (i < BURST_FRAMES - 1) await sleep(70);
    }
    await stillP;
    return best!;
  }, [torchOn, bg, sleeve]);

  const capture = useCallback(async (q: Quad | null, aw: number, ah: number, manual = false) => {
    const v = videoRef.current;
    if (busyRef.current) return;
    if (!v || !v.videoWidth) {
      if (manual) toast({ title: 'Camera not ready', description: 'Give it a second, or tap Restart camera.' });
      return;
    }
    busyRef.current = true;
    const assistedShot = !manual && gateRef.current.isAssisted;
    setProcessing(true);
    fireFeedback();
    let fullCanvas: HTMLCanvasElement | null = null;
    try {
      // Sharpest, least glary frame that still shows the card.
      const best: Picked = await grabBestFrame();
      fullCanvas = best.f.canvas;
      setFrozen(null);
      const f = best.f;
      const src = f.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, f.w, f.h);
      const gray = toGray(src.data, f.w, f.h);
      const hint = best.quad ? scaleQuad(best.quad, f.w / best.sw, f.h / best.sh) : !f.isPhoto && q ? scaleQuad(q, f.w / aw, f.h / ah) : null;
      // Re-detect + fit edge lines at full resolution, then verify the rectified card.
      const loc = hint || q ? locateCard(gray, f.w, f.h, bg, hint, ANALYSIS_W, sleeve, (w, h) => guideRoi(w, h, sleeve)) : null;
      // Auto capture never falls back to a blind centre crop (that produced zoomed, cut-off
      // shots). If the full-res card fails the shape/context checks, keep searching.
      // A shot fired in assist mode skips the strict full-res border checks (they are what
      // kept rejecting real-world shots); the flip check still applies.
      const lenient = manual || assistedShot;
      // A strict re-check rejecting a live-validated card goes straight to assist mode, so the
      // next lock is lenient instead of looping green tick, flash, nothing saved.
      const reject = (msg: string, assist = true) => { if (assist) gateRef.current.forceAssist(); else gateRef.current.reset(); setGate({ ok: false, reason: 'shape', message: msg, progress: 0 }); };
      // The live gate already validated the analysis-res quad, so if the stricter full-res
      // re-check fails we fall back to that validated quad instead of silently dropping the
      // shot (previously: green tick, then nothing saved and no advance to the back).
      const gateQuad = !f.isPhoto && q ? scaleQuad(q, f.w / aw, f.h / ah) : hint;
      let fq: Quad;
      let strictOk = !!loc;
      if (loc && !manual) {
        strictOk = !isClipped(loc.quad, f.w, f.h)
          && !shapeCheck(loc.quad, sleeve === 'soft' ? { ...DEFAULT_SHAPE, aspectTol: 0.04 } : DEFAULT_SHAPE);
      }
      if (loc && (strictOk || manual || (assistedShot && !isClipped(loc.quad, f.w, f.h)))) fq = loc.quad;
      else if (manual) fq = hint ?? centreQuad(f.w, f.h);
      else if (gateQuad && !isClipped(gateQuad, f.w, f.h)) fq = gateQuad;
      else { reject('Move back so the whole card is visible'); return; }
      // Manual shutter: never silently keep an obviously bad shot. Say what is wrong; a second
      // tap within a few seconds keeps it anyway (the seller may know better).
      if (manual) {
        const issue = manualShotIssue({ quad: best.quad, clipped: best.clipped, sharp: best.sharp });
        if (issue && Date.now() > manualOverrideRef.current) {
          manualOverrideRef.current = Date.now() + MANUAL_OVERRIDE_MS;
          setGate({ ok: false, reason: issue.kind, message: issue.message, progress: 0 });
          toast({ title: issue.kind === 'blurry' ? 'Photo looks blurry' : 'Card is cut off', description: `${issue.message} Or tap Take photo again to keep this one anyway.` });
          return;
        }
        if (issue) toast({ title: 'Kept anyway', description: issue.kind === 'blurry' ? 'This photo may look soft on the listing. Retake it if you can.' : 'Part of the card may be missing. Retake it if you can.' });
        manualOverrideRef.current = 0;
      }
      // White balance reference: the mat around the card, sampled on the full-res frame.
      const mat = sampleMat(src.data, f.w, f.h, fq);
      // Straighten at the card's real pixel size (89 x 65 mm, never upscaled, corners re-ordered
      // so a rotated card still comes out upright), keeping a 2 mm bleed on every edge: the
      // saved photo covers 93 x 69 mm so the whole card and its edges always show.
      const { px: out, ow, oh, quad: rq, cardRect } = rectifyCard(src.data, f.w, f.h, fq);
      fq = rq;
      // Post-warp sanity at low res on the card ONLY (no border): uniform card border on all
      // sides, and the back must differ from the front.
      const SW = 252, SH = 352;
      const small = toGray(warpQuad(src.data, f.w, f.h, fq, SW, SH), SW, SH);
      if (!lenient && strictOk && !borderBandOk(small, SW, SH)) { reject('Move back so the whole card border is visible'); return; }
      const sig = cardSignature(small, SW, SH);
      if (side === 'back' && frontSigRef.current && signatureDistance(sig, frontSigRef.current) < SAME_FACE_DISTANCE) {
        reject('Flip the card over', false); toast({ title: 'Flip the card over', description: 'That looks like the front again. Turn the card over to scan the back.' }); return;
      }
      if (side === 'front') frontSigRef.current = sig;
      // Colour from a white/grey mat only; on a black or coloured surface the card is left as shot.
      matReferencedColour(out, mat);
      const blob: Blob = await encodeJpeg(out, ow, oh);
      // Untouched full-res still (the "original master"), uploaded next to the listing images
      // so the card can be re-cropped or re-processed later. Encoded in the background so the
      // next shot is not delayed.
      const rawCanvas = fullCanvas; fullCanvas = null;
      const raw = encodeRaw(rawCanvas).then((b) => b, () => null).finally(() => releaseCanvas(rawCanvas));
      setShots((s) => {
        if (s[side]) URL.revokeObjectURL(s[side]!.url);
        return { ...s, [side]: { blob, url: URL.createObjectURL(blob), raw } };
      });
      // Corner micro-blur check on the chosen frame (auto captures only).
      const lowResTip = isLowRes(cardRect.y1 - cardRect.y0) ? ' Tip: move the phone closer for a sharper photo.' : '';
      const cs = !manual && best.quad ? cornerSharpness(best.g, best.sw, best.sh, best.quad) : null;
      setCornerWarn(cs?.blurry ? side : null);
      toast(side === 'front'
        ? { title: 'Front saved ✓', description: 'Now flip the card over to capture the back.' + lowResTip }
        : { title: 'Back saved ✓', description: 'Both sides captured.' + lowResTip });
      setSide((cur) => (cur === 'front' ? 'back' : cur));
      // Pause before the next auto shot (flip time), and after a whole card wait for it to be lifted.
      armingRef.current.afterCapture(performance.now(), side === 'back');
      gateRef.current.resetAll();
      guideRef.current.reset();
      smoothRef.current.reset(); lockRef.current.reset();
    } catch (e: any) {
      toast({ title: 'Capture failed', description: e?.message || 'Try again', variant: 'destructive' });
    } finally {
      releaseCanvas(fullCanvas); // early exits (rejects, errors) free the full-res frame here
      setFrozen(null);
      setProcessing(false);
      // short cool-down so flipping the card doesn't trigger an instant second shot
      setTimeout(() => { busyRef.current = false; }, 900);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fireFeedback reads refs + muted only
  }, [side, bg, sleeve, grabBestFrame, toast, muted]);

  // Analysis loop
  const noCardSinceRef = useRef<number | null>(null);
  const [noCardLong, setNoCardLong] = useState(false);
  const [compatMode, setCompatMode] = useState(false);
  useEffect(() => {
    if (done) return;
    let raf = 0, last = 0, inFlight = false, inFlightSince = 0, alive = true;
    const matHint = calibratedMat && calibratedMat.isUniform !== false
      ? { r: calibratedMat.r, g: calibratedMat.g, b: calibratedMat.b, threshold: calibratedMat.threshold, maskMode: calibratedMat.maskMode }
      : null;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (inFlight && t - inFlightSince > 2500) inFlight = false;
      const v = videoRef.current;
      if (!v || !v.videoWidth || t - last < FRAME_INTERVAL_MS || busyRef.current || inFlight) return;
      last = t;
      const aw = ANALYSIS_W, ah = Math.round((ANALYSIS_W * v.videoHeight) / v.videoWidth);
      const c = (analysisRef.current ??= document.createElement('canvas'));
      if (c.width !== aw || c.height !== ah) { c.width = aw; c.height = ah; setDims({ w: aw, h: ah }); }
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      const client = (detectRef.current ??= new DetectClient());
      inFlight = true;
      inFlightSince = t;
      void client.analyse(v, ctx, aw, ah, bg, sleeve, guideRoi(aw, ah, sleeve), matHint).then(({ d, light, sharp, motion, cornerBlurry }) => {
        inFlight = false;
        if (!alive || busyRef.current) return;
        if (client.workerFailed) setCompatMode(true);
        // No card edges found for a while: say why and point at the fixes / manual button.
        if (d.quad) noCardSinceRef.current = null; else noCardSinceRef.current ??= t;
        setNoCardLong(noCardSinceRef.current !== null && t - noCardSinceRef.current > NO_CARD_HINT_MS);
        // Smoothed corners drive the outline, the arrows and the gate's stability checks;
        // the capture itself re-detects fresh full-resolution corners.
        const sq = smoothRef.current.update(d.quad, aw, ah);
        const cfg = gateConfigFor(sleeve);
        const st = gateRef.current.update({ ...d, quad: sq }, sharp, t, light, { motion, cornerBlurry });
        // Held back (paused, settling after a shot, waiting for the card to be lifted, or Manual
        // mode): keep the outline, arrows and quality score live but never count toward a shot.
        const a = armingRef.current.update(t, !!d.quad);
        setArm((prev) => (armKey(prev) === armKey(a) ? prev : a));
        if (!a.armed) gateRef.current.resetAll();
        // Steady corner lock (EMA + hysteresis): drives the outline, so a missed frame or a
        // couple of pixels of detector jitter never flashes or jumps the lines on screen.
        const ls = lockRef.current.update(d.quad, aw, ah);
        setLockState(ls);
        lastQuadRef.current = d.quad ?? ls.quad;
        const shown = ls.quad;
        setQuad(shown);
        setGuidance(guideRef.current.update(shown, aw, ah));
        setGlareHint(glareRef.current.update(light, cfg.maxGlare, cfg.maxEdgeGlare));
        setGate(st);
        // Fire on the strict gate, or once the corners are confirmed and holding still.
        if (shouldAutoCapture({ gate: st, lock: ls, armed: a.armed, motion })) void capture(d.quad ?? ls.quad, aw, ah);
      }, () => { inFlight = false; });
    };
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [bg, sleeve, capture, done, calibratedMat]);

  const retake = (s: Side) => {
    setCornerWarn(null);
    setShots((cur) => { if (cur[s]) URL.revokeObjectURL(cur[s]!.url); const n = { ...cur }; delete n[s]; return n; });
    setSide(s);
    armingRef.current.reset();
    gateRef.current.resetAll();
    guideRef.current.reset();
    smoothRef.current.reset(); lockRef.current.reset();
  };

  const manualShutter = () => void capture(lastQuadRef.current, dims.w, dims.h, true);

  const persistShotsForReload = useCallback(async () => {
    await saveAutocardCaptures({ front: shots.front?.blob, back: shots.back?.blob });
  }, [shots]);

  const save = async () => {
    if (!shots.front || !shots.back) return;
    if (!user) { router.push('/sign-in?redirect=/sell/autofast'); return; }
    setSaving(true);
    try {
      const files = [
        new File([shots.front.blob], 'autocard-front.jpg', { type: 'image/jpeg' }),
        new File([shots.back.blob], 'autocard-back.jpg', { type: 'image/jpeg' }),
      ];
      // Identify (or reuse the eBay-button result) while the images upload.
      const [imageUrls, idRes, captureOriginalUrls] = await Promise.all([
        uploadImages(files, `products/${user.uid}`), identify(),
        uploadCaptureOriginals(user.uid, { front: shots.front.raw, back: shots.back.raw }),
      ]);
      if (!idRes.ok && isStaleServerActionError(new Error(idRes.error || ''))) {
        if (handleStaleDeploy(new Error(idRes.error || ''), { beforeReload: persistShotsForReload })) return;
      }
      const fields = buildDraftFields(idRes.ok ? idRes.identity : null);
      const draftId = await saveDraftListing((await getCurrentUserIdToken()) ?? '', {
        ...fields, quantity: 1,
        isReverseBidding: false, autoRepricingEnabled: false, isVault: false, imageUrls,
        ...(captureOriginalUrls.length ? { captureOriginalUrls } : {}),
      } as any);
      toast(idRes.ok
        ? { title: 'Draft created', description: 'Card details filled in. Check them, add a price and publish.' }
        : { title: 'Draft created', description: "Couldn't identify the card automatically. Add the details and a price, then publish." });
      router.push(`/sell/create?edit=${draftId}`);
    } catch (e: any) {
      if (handleStaleDeploy(e, { beforeReload: persistShotsForReload })) return;
      toast({ title: 'Could not save', description: e?.message || 'Upload failed', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  /** Identify once per front/back pair; the eBay button and draft save share the result. */
  const identify = (): Promise<IdentifyCardResult> => {
    const key = `${shots.front?.url}|${shots.back?.url}`;
    if (identityRef.current?.key === key) return identityRef.current.res;
    const res = (async (): Promise<IdentifyCardResult> => {
      const [front, back] = await Promise.all([blobToAiDataUri(shots.front!.blob), blobToAiDataUri(shots.back!.blob)]);
      return identifyCardForEbay((await getCurrentUserIdToken()) ?? '', front, back);
    })().catch((e: any): IdentifyCardResult => ({ ok: false, error: e?.message || 'Identification failed' }));
    identityRef.current = { key, res };
    // Failed attempts are not cached, so a retry can succeed.
    void res.then((r) => { if (!r.ok && identityRef.current?.key === key) identityRef.current = null; });
    return res;
  };

  /** Optional: identify the card with AI and open eBay AU sold listings. Never scrapes eBay. */
  const checkEbaySold = async () => {
    if (!shots.front || !shots.back || ebay.busy) return;
    if (!user) { router.push('/sign-in?redirect=/sell/autofast'); return; }
    // Open the window synchronously on tap so popup blockers allow it; navigate it later.
    const win = window.open('about:blank', '_blank');
    try { if (win) { win.opener = null; win.document.title = 'Identifying card…'; win.document.body.innerHTML = '<p style="font-family:sans-serif;padding:24px">Identifying your card… eBay sold listings will open here.</p>'; } } catch { /* cross-origin guard */ }
    setEbay({ open: true, busy: true, query: '' });
    try {
      const res = await identify();
      if (!res.ok) {
        win?.close();
        if (handleStaleDeploy(new Error(res.error || ''), { beforeReload: persistShotsForReload })) return;
        setEbay({ open: true, busy: false, query: '', error: res.error });
        return;
      }
      if (win && !win.closed) win.location.href = ebaySoldUrl(res.query);
      setEbay({ open: true, busy: false, query: res.query, identified: res.query });
    } catch (e: any) {
      win?.close();
      if (handleStaleDeploy(e, { beforeReload: persistShotsForReload })) return;
      setEbay({ open: true, busy: false, query: '', error: e?.message || 'Identification failed. You can type a search instead.' });
    }
  };

  const nextProduct = () => { setCornerWarn(null); setGate(null); setQuad(null); setGuidance(null); lastQuadRef.current = null; (['front', 'back'] as Side[]).forEach((s) => shots[s] && URL.revokeObjectURL(shots[s]!.url)); setShots({}); setSide('front'); frontSigRef.current = null; gateRef.current.resetAll(); guideRef.current.reset(); smoothRef.current.reset(); lockRef.current.reset(); };

  // Autofast: hand the pair off to the background queue and reset for the next card.
  const handedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rapid || !onPair || !shots.front || !shots.back) return;
    const key = `${shots.front.url}|${shots.back.url}`;
    if (handedRef.current === key) return;
    handedRef.current = key;
    onPair(shots.front.blob, shots.back.blob, { front: shots.front.raw, back: shots.back.raw });
    toast({ title: 'Card saved ✓', description: 'Next card: scan the front.' });
    nextProduct();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rapid, onPair, shots]);

  // Colours follow the lock phase only (with hysteresis), never per-frame gate reasons.
  const locked = lockState.phase === 'locked' && !!quad;
  const stroke = locked ? '#22c55e' : lockState.phase === 'acquiring' ? '#facc15' : '#ffffff';
  // "All good": corners confirmed, or the gate is only waiting for the card to hold still / focus.
  const holding = locked || (!!quad && !!gate && (gate.ok || gate.reason === 'unstable' || gate.reason === 'blurry'));
  const gateZoom: Zoom = !gate || gate.ok ? null
    : gate.reason === 'clipped' || gate.reason === 'too_close' || gate.reason === 'surround' ? 'back'
    : gate.reason === 'too_small' || (gate.reason === 'background' && gate.message === 'Move closer') ? 'closer' : null;
  const zoom: Zoom = guidance?.zoom ?? gateZoom;
  const tiltText = gate && !gate.ok && (gate.reason === 'tilted' || gate.reason === 'shape' || gate.reason === 'aspect') ? tiltCaption(guidance) : null;
  const guide = guideQuads(dims.w, dims.h, sleeve);
  const gState = guideState(quad, dims.w, dims.h, sleeve);
  const showGuide = !cameraError && !processing;
  const captureFrame = locked && quad ? expandQuad(quad, { frameW: dims.w, frameH: dims.h }) : null;
  const lockProgress = locked ? Math.min(1, lockState.stableFrames / 10) : 0;
  const armText = armCaption(arm);
  const caption = cameraError ? `Camera unavailable: ${cameraError}` : cameraStalled ? 'Camera paused. Tap Restart camera.' : armText ? armText : noCardLong && !quad ? NO_CARD_HINT : tiltText ?? (gState === 'idle' && gate && !gate.ok && (gate.reason === 'no_card' || gate.reason === 'not_portrait') ? GUIDE_PROMPT : gate?.message) ?? 'Starting camera…';

  const isPresetTimer = (TIMER_PRESETS_MS as readonly number[]).includes(captureSettings.settleMs);
  const showCustomTimer = customTimerOpen || !isPresetTimer;

  return (
    <div className="space-y-3" onPointerDownCapture={unlockAudio}>
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setCustomTimerSec(String(captureSettings.settleMs / 1000));
            setCustomTimerOpen(!(TIMER_PRESETS_MS as readonly number[]).includes(captureSettings.settleMs));
            setShowPacing(true);
          }}
          aria-expanded={showPacing}
          aria-label="Capture options"
          data-testid="autocard-settings"
        >
          ⚙ Options
        </Button>
        <Button
          size="sm"
          variant={showBoothSetup ? 'default' : 'outline'}
          onClick={() => setShowBoothSetup((v) => !v)}
          aria-expanded={showBoothSetup}
          data-testid="autocard-booth-toggle"
        >
          📐 Booth
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="px-2"
          onClick={toggleMute}
          aria-pressed={muted}
          aria-label={muted ? 'Unmute shutter sound' : 'Mute shutter sound'}
          data-testid="autocard-mute"
        >
          {muted ? '🔇' : '🔊'}
        </Button>
        {topBarActions && (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {topBarActions}
          </div>
        )}
      </div>

      {showBoothSetup && (
        <PhotoBoothSetupHelper
          isManual={captureSettings.mode === 'manual'}
          onSwitchToManual={() => setMode('manual')}
          onClose={() => setShowBoothSetup(false)}
        />
      )}

      <Dialog open={showPacing} onOpenChange={setShowPacing}>
        <DialogContent className="max-w-md" data-testid="autocard-pacing">
          <DialogHeader>
            <DialogTitle>Scanner Options</DialogTitle>
            <DialogDescription>Configure save destination, background, sleeve, mode, and timer.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            {dest && onDestChange && (
              <div className="space-y-1.5">
                <div className="font-medium">Save to</div>
                <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Save to" data-testid="autofast-dest">
                  {(['listing', 'collection'] as const).map((d) => (
                    <Button
                      key={d}
                      type="button"
                      size="sm"
                      role="radio"
                      aria-checked={dest === d}
                      data-dest={d}
                      variant={dest === d ? 'default' : 'outline'}
                      onClick={() => onDestChange(d)}
                    >
                      {d === 'listing' ? 'Listing' : 'Collection'}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="font-medium">Background</div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Background">
                {(['auto', 'white', 'black'] as Background[]).map((b) => (
                  <Button key={b} type="button" size="sm" variant={bg === b ? 'default' : 'outline'} onClick={() => setBg(b)} aria-pressed={bg === b}>
                    {b[0].toUpperCase() + b.slice(1)}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={captureEmptyBackground}
                  disabled={!!cameraError}
                  data-testid="autocard-calibrate-bg"
                >
                  Sample empty surface (no card)
                </Button>
                {calibratedMat && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-full border border-border"
                      style={{ backgroundColor: calibratedMat.hex }}
                    />
                    <span className="font-mono">{calibratedMat.hex}</span>
                    <span>({calibratedMat.background})</span>
                    <button
                      type="button"
                      onClick={resetBackgroundCalibration}
                      className="underline hover:text-foreground ml-1"
                    >
                      Reset
                    </button>
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-medium">Sleeve</div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sleeve">
                {SLEEVES.map((o) => (
                  <Button key={o.id} type="button" size="sm" variant={sleeve === o.id ? 'default' : 'outline'} onClick={() => setSleeve(o.id)} aria-pressed={sleeve === o.id} data-testid={`autocard-sleeve-${o.id}`}>
                    {o.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-medium">Mode</div>
              <div className="flex items-center gap-1.5" role="group" aria-label="Capture mode">
                {(['auto', 'manual'] as CaptureMode[]).map((m) => (
                  <Button key={m} type="button" size="sm" variant={captureSettings.mode === m ? 'default' : 'outline'} onClick={() => setMode(m)} aria-pressed={captureSettings.mode === m} data-testid={`autocard-mode-${m}`}>
                    {m === 'auto' ? 'Auto' : 'Manual'}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-medium">Timer (between cards)</div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Timer between cards" data-testid="autocard-settle">
                {TIMER_PRESETS_MS.map((ms) => {
                  const active = !customTimerOpen && captureSettings.settleMs === ms;
                  return (
                    <Button
                      key={ms}
                      type="button"
                      size="sm"
                      variant={active ? 'default' : 'outline'}
                      aria-pressed={active}
                      onClick={() => {
                        setCustomTimerOpen(false);
                        updateCaptureSettings({ settleMs: ms });
                      }}
                    >
                      {ms / 1000}s
                    </Button>
                  );
                })}
                <Button
                  type="button"
                  size="sm"
                  variant={showCustomTimer ? 'default' : 'outline'}
                  aria-pressed={showCustomTimer}
                  onClick={() => {
                    setCustomTimerSec(String(captureSettings.settleMs / 1000));
                    setCustomTimerOpen(true);
                  }}
                >
                  Other
                </Button>
              </div>
              {showCustomTimer && (
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    type="number"
                    min={0}
                    max={60}
                    step={0.5}
                    value={customTimerSec}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomTimerSec(val);
                      const num = Number(val);
                      if (Number.isFinite(num) && num >= 0) {
                        updateCaptureSettings({ settleMs: Math.round(num * 1000) });
                      }
                    }}
                    className="h-8 w-24"
                    placeholder="Seconds"
                    aria-label="Custom timer in seconds"
                    data-testid="autocard-settle-custom"
                  />
                  <span className="text-xs text-muted-foreground">seconds before next auto shot</span>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Time to flip or swap the card before the next auto shot.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" onClick={() => setShowPacing(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {zoomRange && !done && (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Camera zoom" data-testid="autocard-zoom-chip">
          <span className="font-medium">Zoom:</span>
          {([1, 2] as ZoomLevel[]).map((z) => (
            <Button key={z} size="sm" variant={zoomLevel === z ? 'default' : 'outline'} onClick={() => void chooseZoom(z)} aria-pressed={zoomLevel === z}>{z}×</Button>
          ))}
          <span className="text-xs text-muted-foreground">{ZOOM_HINT}</span>
        </div>
      )}

      {/* Always mounted (only hidden between cards) so the <video> keeps its camera stream.
          Unmounting it here used to leave a blank white box after each card in Autofast. */}
        <div className={`relative mx-auto w-[70%] overflow-hidden rounded-xl bg-slate-900 ${done ? 'hidden' : ''}`} style={{ aspectRatio: `${dims.w} / ${dims.h}` }} onPointerDown={onViewfinderTap} data-testid="autocard-viewfinder">
          <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" data-testid="autocard-video"
            onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth && v.videoHeight) setDims({ w: ANALYSIS_W, h: Math.round((ANALYSIS_W * v.videoHeight) / v.videoWidth) }); }} />
          {frozen && <img src={frozen} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" data-testid="autocard-frozen" />}
          {showGuide && (
            // Steady 89 x 65 mm target with corner brackets. viewBox in raw-frame (analysis)
            // coordinates + "xMidYMid slice" = exactly the <video>'s object-cover transform.
            <svg className="absolute inset-0 h-full w-full pointer-events-none" viewBox={`0 0 ${dims.w} ${dims.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden data-testid="autocard-ghost" data-state={gState} data-lock={lockState.phase}>
              {(() => { const o = guide.outline; const gw = o[1].x - o[0].x, gh = o[3].y - o[0].y; const bl = gw * 0.16; const col = locked ? '#22c55e' : lockState.phase === 'acquiring' ? '#facc15' : '#fff'; return (
                <g className="motion-safe:transition-colors">
                  <rect x={o[0].x} y={o[0].y} width={gw} height={gh} rx={gw * 0.05} fill="none" stroke={col} strokeOpacity={locked ? 0.35 : 0.4} strokeWidth={1.5} strokeDasharray="6 6" />
                  {[[o[0].x, o[0].y, 1, 1], [o[1].x, o[1].y, -1, 1], [o[2].x, o[2].y, -1, -1], [o[3].x, o[3].y, 1, -1]].map(([x, y, sx, sy], i) => (
                    <path key={i} d={`M${x},${y + sy * bl} L${x},${y} L${x + sx * bl},${y}`} fill="none" stroke={col} strokeOpacity={0.9} strokeWidth={3} strokeLinecap="round" />
                  ))}
                </g>
              ); })()}
            </svg>
          )}
          {flashKey > 0 && <div key={flashKey} className="ac-flash pointer-events-none absolute inset-0 bg-white" data-testid="autocard-flash" />}
          <style>{`@keyframes ac-flash{from{opacity:1}to{opacity:0}}@keyframes ac-flash-soft{from{opacity:.35}to{opacity:0}}.ac-flash{opacity:0;animation:ac-flash ${FLASH_MS}ms ease-out forwards}@media (prefers-reduced-motion: reduce){.ac-flash{animation:ac-flash-soft 300ms linear forwards}}`}</style>
          <svg className="absolute inset-0 h-full w-full pointer-events-none" viewBox={`0 0 ${dims.w} ${dims.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
            {/* Only confirmed corners are drawn (no flickering search polygon): the card's
                smoothed corners as brackets, and the 93 x 69 mm capture area (+2 mm bleed). */}
            {quad && lockState.phase !== 'searching' && !processing && (
              <g data-testid="autocard-outline" data-lock={lockState.phase}>
                <polygon points={quad.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={stroke} strokeOpacity={locked ? 0.85 : 0.35} strokeWidth={locked ? 2 : 1.5} />
                {locked && quad.map((p, i) => {
                  const n = quad[(i + 1) % 4], c = quad[(i + 3) % 4], k = 0.18;
                  return <path key={i} d={`M${p.x + (c.x - p.x) * k},${p.y + (c.y - p.y) * k} L${p.x},${p.y} L${p.x + (n.x - p.x) * k},${p.y + (n.y - p.y) * k}`} fill="none" stroke="#22c55e" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />;
                })}
              </g>
            )}
            {captureFrame && !processing && (
              <polygon data-testid="autocard-capture-frame" points={captureFrame.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#fff" strokeOpacity={0.6} strokeWidth={1} strokeDasharray="4 4" />
            )}
          </svg>
          {!cameraError && !processing && gState !== 'idle' && <GuidanceOverlay guidance={guidance} zoom={zoom} holding={holding} progress={gate?.ok ? 1 : Math.max(gate?.progress ?? 0, lockProgress)} glare={glareHint && !holding} />}
          <div className="absolute top-2 left-2 rounded-full bg-black/70 px-3 py-1 text-xs font-bold text-white">
            {side === 'front' ? '1 / 2 Front' : '2 / 2 Back'}
          </div>
          {!cameraError && !processing && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setPaused((p) => !p)}
              aria-pressed={paused}
              data-testid="autocard-video-pause"
              className={`absolute top-2 right-2 z-20 rounded-full px-3 py-1 text-xs font-bold text-white shadow-md backdrop-blur-sm transition-colors ${
                paused ? 'bg-amber-500 hover:bg-amber-600' : 'bg-black/70 hover:bg-black/85'
              }`}
              title="Pause or resume auto-capture (or tap outside the guide)"
            >
              {paused ? '▶ Resume' : '⏸ Pause'}
            </button>
          )}
          {paused && !cameraError && !processing && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/35">
              <div className="rounded-xl bg-black/80 px-4 py-2 text-center text-white shadow-lg">
                <div className="text-sm font-black uppercase tracking-wider text-amber-300">Paused</div>
                <div className="text-[11px] text-white/80">Tap outside the guide or press Resume</div>
              </div>
            </div>
          )}
          {gate?.quality && quad && !cameraError && !processing && (
            <div className={`absolute top-10 right-2 rounded-full px-3 py-1 text-xs font-bold text-white ${gate.quality.score >= 80 ? 'bg-green-600/90' : gate.quality.score >= 50 ? 'bg-amber-500/90' : 'bg-red-600/90'}`}
              data-testid="autocard-quality" data-score={gate.quality.score} title={gate.quality.reasons.join(' · ') || 'Looks good'}>
              Quality {gate.quality.score}
            </div>
          )}
          {gate?.assisted && !cameraError && (
            <div className="absolute top-2 right-2 rounded-full bg-green-600/90 px-3 py-1 text-xs font-bold text-white" data-testid="autocard-assist">Easy capture on</div>
          )}
          <div className="absolute bottom-2 inset-x-6 rounded-md bg-black/60 px-2 py-1 text-center text-xs text-white sm:text-sm" role="status" aria-live="polite" aria-atomic="true" data-testid="autocard-guidance">
            {caption}
            {gate && !gate.ok && gate.progress > 0 && (
              <div className="mt-1 h-1 w-full rounded bg-white/30"><div className="h-1 rounded bg-green-400" style={{ width: `${gate.progress * 100}%` }} /></div>
            )}
          </div>
        </div>

      {!done && (
        <div className="flex gap-2">
          <Button onClick={manualShutter} variant={captureSettings.mode === 'manual' ? 'default' : 'secondary'} className="flex-1 h-12" disabled={!!cameraError || processing} data-testid="autocard-shutter">
            {processing ? 'Processing…' : captureSettings.mode === 'manual' ? `Take photo (${side})` : `Take photo manually (${side})`}
          </Button>
          {captureSettings.mode === 'auto' && (
            <Button onClick={() => setPaused((p) => !p)} variant={paused ? 'default' : 'outline'} className="h-12" aria-pressed={paused} data-testid="autocard-pause">
              {paused ? '▶ Resume' : '⏸ Pause'}
            </Button>
          )}
          {(cameraError || cameraStalled) && (
            <Button onClick={restartCamera} variant="outline" className="h-12" data-testid="autocard-restart-camera">Restart camera</Button>
          )}
          {torchSupported && (
            <Button onClick={toggleTorch} variant={torchOn ? 'default' : gate?.ok === false && gate.reason === 'low_light' ? 'default' : 'outline'} className="h-12" aria-pressed={torchOn} data-testid="autocard-torch">
              {torchOn ? 'Torch off' : 'Torch on'}
            </Button>
          )}
        </div>
      )}

      {compatMode && !done && (
        <p className="text-xs text-muted-foreground" data-testid="autocard-compat">Card detection is running in compatibility mode on this browser, so auto capture may be a little slower. Take photo always works.</p>
      )}

      {cornerWarn && shots[cornerWarn] && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-yellow-400 bg-yellow-50 p-3 text-sm text-yellow-900" role="alert" data-testid="autocard-corner-warn">
          <span className="flex-1">{CORNER_BLUR_MESSAGE} ({cornerWarn})</span>
          <Button size="sm" onClick={() => retake(cornerWarn)} data-testid="autocard-corner-rescan">Rescan</Button>
          <Button size="sm" variant="outline" onClick={() => setCornerWarn(null)} data-testid="autocard-corner-keep">Keep</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {(['front', 'back'] as Side[]).map((s) => (
          <div key={s} className="space-y-2">
            <div className="text-sm font-medium capitalize">{s}</div>
            <div className="rounded-lg border bg-muted overflow-hidden" style={{ aspectRatio: `${CAPTURE_W_MM} / ${CAPTURE_H_MM}` }}>
              {shots[s] ? <img src={shots[s]!.url} alt={`Captured ${s} of card`} className="h-full w-full object-contain" data-testid={`autocard-${s}`} /> : null}
            </div>
            {shots[s] && <Button size="sm" variant="outline" className="w-full" onClick={() => retake(s)}>Retake {s}</Button>}
          </div>
        ))}
      </div>

      {done && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="flex-1 h-12" onClick={save} disabled={saving}>{saving ? 'Identifying & uploading…' : 'Create listing draft'}</Button>
          <Button className="flex-1 h-12" variant="outline" onClick={checkEbaySold} disabled={saving || ebay.busy} data-testid="autocard-ebay">
            {ebay.busy ? 'Identifying…' : 'Check eBay sold'}
          </Button>
          <Button className="flex-1 h-12" variant="outline" onClick={nextProduct} disabled={saving}>Discard & start over</Button>
        </div>
      )}

      <Dialog open={ebay.open} onOpenChange={(o) => setEbay((e) => ({ ...e, open: o }))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>eBay sold prices</DialogTitle>
            <DialogDescription>
              {ebay.busy ? 'Identifying the card from your photos…' : ebay.error ? ebay.error : 'Edit the search if anything looks wrong, then open eBay.'}
            </DialogDescription>
          </DialogHeader>
          <Input value={ebay.query} onChange={(e) => setEbay((s) => ({ ...s, query: e.target.value }))} placeholder="e.g. 2019 Panini Prizm Zion Williamson #248" disabled={ebay.busy} aria-label="eBay search" data-testid="autocard-ebay-query" />
          <DialogFooter>
            <Button asChild={!!ebay.query.trim() && !ebay.busy} disabled={!ebay.query.trim() || ebay.busy}>
              {ebay.query.trim() && !ebay.busy ? <a href={ebaySoldUrl(ebay.query)} target="_blank" rel="noopener noreferrer">Open eBay sold</a> : <span>Open eBay sold</span>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
