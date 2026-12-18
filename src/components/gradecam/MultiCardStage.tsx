'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openHiResCamera } from '@/lib/autocard/hires-capture';
import { loadCalibratedMat } from '@/lib/autocard/mat-calibration';
import type { Quad } from '@/lib/autocard/geometry';
import { detectCardsInRgba, type DetectedCard } from '@/lib/gradecam/multi/detect-multi';
import { MultiCardOutlines } from './MultiCardOutlines';

interface Props {
  videoRef: React.RefObject<HTMLVideoElement>;
  cards: DetectedCard[];
  ghostFrontQuads?: Quad[];
  onDetected: (cards: DetectedCard[], frameW: number, frameH: number) => void;
  side: 'front' | 'back';
  paused?: boolean;
}

const DETECT_INTERVAL_MS = 220; // ~4.5 fps live multi-card detection

export function MultiCardStage({
  videoRef,
  cards,
  ghostFrontQuads,
  onDetected,
  side,
  paused,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setCameraError(null);

    (async () => {
      try {
        const stream = await openHiResCamera();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (e: any) {
        if (!cancelled) {
          setCameraError(e?.message || 'Camera permission denied or no camera available. You can still upload a photo below.');
        }
      }
    })();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [videoRef, epoch]);

  const syncDims = useCallback((v: HTMLVideoElement) => {
    if (v.videoWidth > 0 && v.videoHeight > 0) {
      setVideoDims({ w: v.videoWidth, h: v.videoHeight });
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (!ready || cameraError) return;
    let raf = 0;

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (paused || t - lastRef.current < DETECT_INTERVAL_MS) return;
      lastRef.current = t;

      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.videoWidth <= 0 || v.videoHeight <= 0) return;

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
      className="relative mx-auto rounded-2xl overflow-hidden bg-black border border-white/15 shadow-lg"
      style={{
        aspectRatio: `${vw} / ${vh}`,
        maxHeight: '70vh',
        width: `min(100%, calc(70vh * ${vw} / ${vh}))`,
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
      <MultiCardOutlines
        cards={cards}
        ghostFrontQuads={ghostFrontQuads}
        frameWidth={vw}
        frameHeight={vh}
        side={side}
      />
    </div>
  );
}
