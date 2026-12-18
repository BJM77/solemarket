'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Flashlight, FlashlightOff, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openHiResCamera } from '@/lib/autocard/hires-capture';
import { tapToFocus } from '@/lib/autocard/capture-feedback';
import { loadCalibratedMat } from '@/lib/autocard/mat-calibration';
import type { Quad } from '@/lib/autocard/geometry';
import { detectCardsInRgba, type DetectedCard } from '@/lib/gradecam/multi/detect-multi';
import { MultiCardOutlines } from './MultiCardOutlines';

interface Props {
  videoRef: React.RefObject<HTMLVideoElement>;
  cards: DetectedCard[];
  ghostFrontQuads?: Quad[];
  /** Optional ghost preview of the bad photo being replaced during phase === 'retake-single'. */
  retakeGhostUrl?: string | null;
  onDetected: (cards: DetectedCard[], frameW: number, frameH: number) => void;
  onTrackReady?: (track: MediaStreamTrack | null) => void;
  side: 'front' | 'back';
  paused?: boolean;
}

const BASE_DETECT_INTERVAL_MS = 220;

export function MultiCardStage({
  videoRef,
  cards,
  ghostFrontQuads,
  retakeGhostUrl,
  onDetected,
  onTrackReady,
  side,
  paused,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const lastRef = useRef(0);
  const detectDurationRef = useRef(0);

  const [ready, setReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [epoch, setEpoch] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [focusRing, setFocusRing] = useState<{ xPct: number; yPct: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setCameraError(null);
    setTorchSupported(false);
    setTorchOn(false);

    (async () => {
      try {
        const stream = await openHiResCamera();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        onTrackReady?.(track);

        const caps = (track?.getCapabilities?.() ?? {}) as Record<string, unknown>;
        setTorchSupported(!!caps.torch);

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (e: any) {
        if (!cancelled) {
          setCameraError(
            e?.message ||
              'Camera permission denied or no camera available. You can still upload a photo below.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      onTrackReady?.(null);
      trackRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [videoRef, epoch, onTrackReady]);

  const syncDims = useCallback((v: HTMLVideoElement) => {
    if (v.videoWidth > 0 && v.videoHeight > 0) {
      setVideoDims({ w: v.videoWidth, h: v.videoHeight });
      setReady(true);
    }
  }, []);

  const handleToggleTorch = async () => {
    const t = trackRef.current;
    if (!t) return;
    const next = !torchOn;
    try {
      await t.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleTapFocus = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setFocusRing({ xPct: nx * 100, yPct: ny * 100 });
    window.setTimeout(() => setFocusRing(null), 650);
    void tapToFocus(trackRef.current, nx, ny);
  };

  useEffect(() => {
    if (!ready || cameraError) return;
    let raf = 0;

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const adaptiveInterval = Math.max(BASE_DETECT_INTERVAL_MS, detectDurationRef.current * 2);
      if (paused || t - lastRef.current < adaptiveInterval) return;
      lastRef.current = t;

      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.videoWidth <= 0 || v.videoHeight <= 0) return;

      const t0 = performance.now();
      const vw = v.videoWidth;
      const vh = v.videoHeight;
      const scale = Math.min(1, 640 / Math.max(vw, vh));
      const sw = Math.max(64, Math.round(vw * scale));
      const sh = Math.max(64, Math.round(vh * scale));

      const c = (canvasRef.current ??= document.createElement('canvas'));
      if (c.width !== sw || c.height !== sh) {
        c.width = sw;
        c.height = sh;
      }
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(v, 0, 0, sw, sh);
      const rgba = ctx.getImageData(0, 0, sw, sh).data;
      const savedMat = loadCalibratedMat(window.localStorage);
      const bg = savedMat?.background ?? 'auto';
      const matHint =
        savedMat && savedMat.isUniform !== false
          ? {
              r: savedMat.r,
              g: savedMat.g,
              b: savedMat.b,
              threshold: savedMat.threshold,
              maskMode: savedMat.maskMode,
            }
          : null;

      const detected = detectCardsInRgba(rgba, sw, sh, {
        bg,
        mat: matHint,
        maxAnalysisEdge: 640,
      });
      detectDurationRef.current = performance.now() - t0;

      const sx = vw / sw;
      const sy = vh / sh;
      onDetected(
        detected.map((d) => ({
          ...d,
          quad: d.quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad,
        })),
        vw,
        vh
      );
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, cameraError, paused, videoRef, onDetected]);

  if (cameraError) {
    return (
      <div className="rounded-2xl border border-rose-500/40 bg-rose-950/50 p-6 text-center space-y-3 text-xs text-rose-100">
        <p>{cameraError}</p>
        <Button type="button" size="sm" variant="secondary" onClick={() => setEpoch((n) => n + 1)}>
          <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
          Retry Camera
        </Button>
      </div>
    );
  }

  const vw = videoDims.w;
  const vh = videoDims.h;

  return (
    <div
      onPointerDown={handleTapFocus}
      className="relative mx-auto rounded-2xl overflow-hidden bg-black border border-white/15 shadow-lg cursor-crosshair select-none w-full h-full flex items-center justify-center"
      style={{
        aspectRatio: `${vw} / ${vh}`,
        maxHeight: '100%',
        maxWidth: '100%',
      }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => syncDims(e.currentTarget)}
        onResize={(e) => syncDims(e.currentTarget)}
        className="w-full h-full object-contain"
        data-testid="gradecam-video"
      />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-zinc-300">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening hi-res camera…
        </div>
      )}

      {/* 30% ghost of the original photo during single-card retake */}
      {retakeGhostUrl && (
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-8">
          <img
            src={retakeGhostUrl}
            alt=""
            aria-hidden="true"
            className="max-h-[75%] aspect-[5/7] object-cover rounded-xl opacity-30 border-2 border-dashed border-amber-300"
          />
        </div>
      )}

      <MultiCardOutlines
        cards={cards}
        ghostFrontQuads={ghostFrontQuads}
        frameWidth={vw}
        frameHeight={vh}
        side={side}
      />

      {/* Tap-to-focus ring */}
      {focusRing && (
        <div
          style={{ left: `${focusRing.xPct}%`, top: `${focusRing.yPct}%` }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border-2 border-amber-400 animate-ping"
        />
      )}

      {/* Torch toggle when rear camera supports it */}
      {torchSupported && ready && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void handleToggleTorch()}
          aria-pressed={torchOn}
          aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
          className={`absolute top-2.5 right-2.5 z-20 rounded-full p-2 text-xs font-bold shadow-md backdrop-blur-sm transition-colors ${
            torchOn ? 'bg-amber-400 text-slate-950' : 'bg-black/70 text-white hover:bg-black/85'
          }`}
        >
          {torchOn ? <Flashlight className="h-4 w-4" /> : <FlashlightOff className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
