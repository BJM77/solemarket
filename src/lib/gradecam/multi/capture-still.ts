/**
 * Adaptive high-resolution still capture for GradeCam multi-card sessions.
 *
 * 1. Focus-aware settle:
 *    - If focusMode === 'manual' (focus locked), skips wait immediately.
 *    - If focusMode === 'continuous' and focusDistance is exposed, polls until focusDistance
 *      stabilizes (up to 450ms); otherwise waits `settleMs` (default 280ms) for tap-shake settle.
 * 2. Tries full-sensor `ImageCapture.takePhoto()` first (12MP on phones), computes sharpness on
 *    a fast 320px downscale, and accepts it only if sharpness >= `sharpnessThreshold`.
 * 3. Falls back to a 3-frame video burst (60ms apart) and picks the sharpest frame.
 */
import { laplacianVariance, toGray } from '@/lib/autocard/detect';

export interface CapturedStill {
  imageData: ImageData;
  source: 'photo' | 'burst';
  sharpness: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function measureCanvasSharpness(src: HTMLCanvasElement | HTMLVideoElement): number {
  const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
  const sh = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
  if (sw <= 0 || sh <= 0) return 0;
  const scale = Math.min(1, 320 / Math.max(sw, sh));
  const w = Math.max(32, Math.round(sw * scale));
  const h = Math.max(32, Math.round(sh * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(src, 0, 0, w, h);
  const g = toGray(ctx.getImageData(0, 0, w, h).data, w, h);
  const mx = Math.round(w * 0.08);
  const my = Math.round(h * 0.08);
  return laplacianVariance(g, w, h, { x0: mx, y0: my, x1: w - mx, y1: h - my });
}

async function waitForAdaptiveSettle(
  track: MediaStreamTrack | null,
  settleMs: number
): Promise<void> {
  const settings = (track?.getSettings?.() ?? {}) as Record<string, unknown>;
  const focusMode = settings.focusMode;
  if (focusMode === 'manual') return;

  if (focusMode === 'continuous' && typeof settings.focusDistance === 'number') {
    const start = Date.now();
    let prev = settings.focusDistance;
    let stableCount = 0;
    while (Date.now() - start < 450) {
      await sleep(75);
      const cur = ((track?.getSettings?.() ?? {}) as Record<string, unknown>).focusDistance;
      if (typeof cur === 'number' && Math.abs(cur - prev) < 0.01) {
        stableCount++;
        if (stableCount >= 2) return;
      } else {
        stableCount = 0;
        if (typeof cur === 'number') prev = cur;
      }
    }
    return;
  }

  if (settleMs > 0) await sleep(settleMs);
}

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not decode captured photo.'));
      img.src = url;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function grabStillWithSettle(
  track: MediaStreamTrack | null,
  video: HTMLVideoElement,
  opts: { settleMs?: number; sharpnessThreshold?: number } = {}
): Promise<CapturedStill> {
  const settleMs = opts.settleMs ?? 280;
  const threshold = opts.sharpnessThreshold ?? 55;

  await waitForAdaptiveSettle(track, settleMs);

  // 1. Try full-sensor ImageCapture.takePhoto() first, gated by sharpness
  const IC = (typeof window !== 'undefined' ? (window as any).ImageCapture : undefined) as
    | (new (t: MediaStreamTrack) => { takePhoto?: () => Promise<Blob> })
    | undefined;

  if (track && IC && typeof IC.prototype?.takePhoto === 'function') {
    try {
      const cap = new IC(track);
      const photoBlob = await Promise.race<Blob | null>([
        cap.takePhoto!(),
        sleep(1500).then(() => null),
      ]);
      if (photoBlob) {
        const photoCanvas = await blobToCanvas(photoBlob);
        const sharp = measureCanvasSharpness(photoCanvas);
        if (sharp >= threshold && photoCanvas.width >= video.videoWidth) {
          const ctx = photoCanvas.getContext('2d', { willReadFrequently: true })!;
          return {
            imageData: ctx.getImageData(0, 0, photoCanvas.width, photoCanvas.height),
            source: 'photo',
            sharpness: sharp,
          };
        }
      }
    } catch {
      // Fall through to 3-frame video burst
    }
  }

  // 2. Fallback: 3-frame video burst (60ms apart), pick sharpest
  let bestCanvas: HTMLCanvasElement | null = null;
  let bestSharp = -1;

  for (let i = 0; i < 3; i++) {
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(video, 0, 0, c.width, c.height);
      const sharp = measureCanvasSharpness(c);
      if (sharp > bestSharp) {
        bestSharp = sharp;
        bestCanvas = c;
      }
    }
    if (i < 2) await sleep(60);
  }

  if (!bestCanvas) throw new Error('Could not grab camera frame.');
  const bestCtx = bestCanvas.getContext('2d', { willReadFrequently: true })!;
  return {
    imageData: bestCtx.getImageData(0, 0, bestCanvas.width, bestCanvas.height),
    source: 'burst',
    sharpness: Math.max(0, bestSharp),
  };
}
