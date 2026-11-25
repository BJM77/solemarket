/**
 * AutoCard premium capture helpers (drop in as src/lib/autocard/hires-capture.ts).
 *
 * Replaces four weak spots in the current pipeline:
 *   1. openHiResCamera()   : asks for up to 4K instead of 1080p.
 *   2. grabStill()         : true full-res still (ImageCapture max size, else a full-res video frame).
 *   3. nativeOutputSize()  : warp at the card's REAL pixel size (exactly 63:88), never upscaled.
 *   4. matReferencedColour(): white balance from the bench/mat, not gray-world, so saturated
 *                             parallels (Prizm blue/red/green) keep their true colour.
 *   5. frameScore()        : picks the burst frame by sharpness AND glare, not sharpness alone.
 *
 * Pure functions are DOM-free and unit-testable. Browser-only helpers are marked.
 */
import { CARD_ASPECT, dist, type Pt, type Quad } from './geometry';
import { laplacianVariance } from './detect';
import { analyseLighting } from './lighting';

/* ------------------------------------------------------------------ 1. Camera */

/** Resolution ladder: first one the device accepts wins. */
const LADDER: Array<{ w: number; h: number }> = [
  { w: 3840, h: 2160 },
  { w: 2560, h: 1440 },
  { w: 1920, h: 1080 },
];

/**
 * Constraint sets tried in order: the resolution ladder, then the plain rear camera, then any
 * camera. `ideal` values rarely throw, but some browsers/drivers still reject large sizes with
 * OverconstrainedError (or fail to start the device), so each step falls back to the next.
 */
export function cameraConstraintLadder(): MediaStreamConstraints[] {
  return [
    ...LADDER.map((r) => ({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: r.w }, height: { ideal: r.h }, frameRate: { ideal: 30 } },
      audio: false,
    })),
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ];
}

/** Errors that will not get better at a lower resolution: stop trying. */
const FATAL_CAMERA_ERRORS = new Set(['NotAllowedError', 'SecurityError', 'NotFoundError', 'AbortError']);

/** Browser only. Opens the rear camera at the highest resolution the device allows. */
export async function openHiResCamera(
  getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream> = (c) => navigator.mediaDevices.getUserMedia(c),
): Promise<MediaStream> {
  let lastErr: unknown;
  for (const c of cameraConstraintLadder()) {
    try {
      return await getUserMedia(c);
    } catch (e) {
      lastErr = e;
      if (FATAL_CAMERA_ERRORS.has((e as DOMException)?.name)) break;
    }
  }
  if (lastErr && typeof (lastErr as Error).message === 'string' && (lastErr as Error).message) throw lastErr;
  throw new Error('Camera unavailable');
}

/**
 * Browser only. Lock exposure / white balance / focus once the card is steady so the burst
 * frames match each other. Each constraint is best-effort; unsupported ones are skipped.
 */
export async function lockCameraSettings(track: MediaStreamTrack | null | undefined): Promise<void> {
  try {
    const caps: any = track?.getCapabilities?.();
    if (!track || !caps) return;
    const adv: any = {};
    if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) adv.exposureMode = 'continuous';
    if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) adv.whiteBalanceMode = 'continuous';
    if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) adv.focusMode = 'continuous';
    if (Object.keys(adv).length) await track.applyConstraints({ advanced: [adv] });
  } catch { /* best effort */ }
}

/* ------------------------------------------------------------------ 2. Still capture */

export interface Still {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  /** true when this came from ImageCapture.takePhoto (sensor-native still) */
  isPhoto: boolean;
}

const MAX_SIDE = 4096;
/** takePhoto budget: past this the shutter falls back to the live video frame. */
export const STILL_TIMEOUT_MS = 1500;

/** Resolve `p`, or reject after `ms` (the timer is always cleared). */
export function withTimeout<T>(p: Promise<T>, ms: number, label = 'timeout'): Promise<T> {
  let id: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, rej) => { id = setTimeout(() => rej(new Error(label)), ms); });
  return Promise.race([p, t]).finally(() => clearTimeout(id));
}

/** Free a canvas's backing store now (iOS Safari caps total canvas memory). */
export function releaseCanvas(c: HTMLCanvasElement | null | undefined): void {
  if (!c) return;
  try { c.width = 0; c.height = 0; } catch { /* ignore */ }
}

/**
 * Sensor-native still via ImageCapture, or null when unavailable, failed, or slower than
 * `timeoutMs` (capability lookup + takePhoto together). Never throws.
 */
export async function takePhotoWithTimeout(track: MediaStreamTrack | null, torchOn = false, timeoutMs = STILL_TIMEOUT_MS): Promise<Blob | null> {
  const IC = (globalThis as any).ImageCapture;
  // takePhoto can switch the torch off on some Android phones.
  if (!IC || !track || torchOn || track.readyState === 'ended') return null;
  try {
    return await withTimeout((async () => {
      const ic = new IC(track);
      let settings: any = { fillLightMode: 'off' };
      try {
        const pc = await ic.getPhotoCapabilities();
        if (pc?.imageWidth?.max) settings = { ...settings, imageWidth: pc.imageWidth.max, imageHeight: pc.imageHeight?.max };
      } catch { /* capabilities optional */ }
      const blob: Blob = await ic.takePhoto(settings);
      return blob && blob.size ? blob : null;
    })(), timeoutMs, 'takePhoto timeout');
  } catch {
    return null;
  }
}

function toCanvas(src: CanvasImageSource, sw: number, sh: number): { canvas: HTMLCanvasElement; w: number; h: number } {
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(src, 0, 0, w, h);
  return { canvas, w, h };
}

/**
 * Browser only. Best still available right now:
 *   - ImageCapture.takePhoto at the sensor's max imageWidth (Android Chrome), unless the torch
 *     is on (takePhoto can switch it off on some phones), else
 *   - a full-resolution frame from the live video (iOS Safari, Firefox).
 */
export async function grabStill(video: HTMLVideoElement, track: MediaStreamTrack | null, torchOn = false, timeoutMs = STILL_TIMEOUT_MS): Promise<Still> {
  const blob = await takePhotoWithTimeout(track, torchOn, timeoutMs);
  if (blob) {
    try {
      const bmp = await createImageBitmap(blob);
      const c = toCanvas(bmp, bmp.width, bmp.height);
      bmp.close?.();
      return { ...c, isPhoto: true };
    } catch { /* fall through to video frame */ }
  }
  return { ...toCanvas(video, video.videoWidth, video.videoHeight), isPhoto: false };
}

/* ------------------------------------------------------------------ 3. Native-size output */

export const MIN_UNIT = 1;    // never upscale: a small card gives a small (flagged) image, not a blurry enlargement
export const MAX_UNIT = 30;   // 30 * 88 = 2640 px tall: keeps files reasonable
/** eBay recommends >= 1600 px on the longest side for zoom. */
export const RECOMMENDED_LONG_SIDE = 1600;

/** True when the output is below the recommended size: tell the seller to move closer / use a better camera mode. */
export const isLowRes = (oh: number) => oh < RECOMMENDED_LONG_SIDE;

/**
 * Output size matching the card's real pixel size, always exactly 63:88 (unit * 63 x unit * 88)
 * and capped at MAX_UNIT. A card measured at 900 px tall yields 880, not an upscaled 1056/1760.
 * Neither axis is ever upsampled. Use isLowRes(oh) to warn the seller when the result is under
 * the recommended 1600 px.
 */
export function nativeOutputSize(quad: Quad, maxUnit = MAX_UNIT, minUnit = MIN_UNIT): { ow: number; oh: number } {
  const hPx = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
  const wPx = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2;
  // Use the smaller implied scale so neither axis is upsampled.
  const unit = Math.floor(Math.min(hPx / 88, wPx / 63));
  const u = Math.max(Math.max(1, minUnit), Math.min(maxUnit, Number.isFinite(unit) ? unit : 1));
  return { ow: u * 63, oh: u * 88 };
}

/* ------------------------------------------------------------------ 4. Colour */

function inConvexQuad(p: Pt, q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (c !== 0) { const s = c > 0 ? 1 : -1; if (sign && s !== sign) return false; sign = s; }
  }
  return true;
}

export interface MatReference { r: number; g: number; b: number; luma: number; neutral: boolean }

/**
 * Average colour of the bench/mat around the card (pixels outside the quad, a margin away
 * from it). `neutral` is true only for a clean white/grey mat: bright enough and low
 * saturation. Black mats carry too little signal to balance against, so they report false.
 */
export function sampleMat(rgba: Uint8ClampedArray, w: number, h: number, quad: Quad): MatReference {
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4, cy = quad.reduce((s, p) => s + p.y, 0) / 4;
  // Grow the quad outward 6% so card edges / sleeve plastic are not sampled as "mat".
  const grown = quad.map((p) => ({ x: cx + (p.x - cx) * 1.06, y: cy + (p.y - cy) * 1.06 })) as Quad;
  const step = Math.max(2, Math.floor(Math.min(w, h) / 160));
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    if (inConvexQuad({ x, y }, grown)) continue;
    const i = (y * w + x) * 4;
    r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
  }
  if (n < 50) return { r: 0, g: 0, b: 0, luma: 0, neutral: false };
  r /= n; g /= n; b /= n;
  const luma = (r * 77 + g * 150 + b * 29) / 256;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  return { r, g, b, luma, neutral: luma >= 110 && luma <= 245 && sat <= 45 };
}

/**
 * White balance + exposure referenced to the mat (in place, RGBA).
 *   - Clean white/grey mat: gains make the mat neutral and bring it to a consistent brightness.
 *     The card's own colours are never used as the reference.
 *   - Anything else (black mat, coloured surface): returns the pixels UNCHANGED. Honest colour
 *     beats a guessed correction when the listing is about a parallel's exact shade.
 * Gains are clamped so a bad sample can never wreck an image. Sample the mat from the
 * full-res frame BEFORE warping and pass the result in.
 */
export function matReferencedColour(px: Uint8ClampedArray, mat: MatReference, targetLuma = 232): { applied: boolean; gains: [number, number, number] } {
  if (!mat.neutral) return { applied: false, gains: [1, 1, 1] };
  const avg = (mat.r + mat.g + mat.b) / 3;
  const exposure = Math.min(1.3, Math.max(0.8, targetLuma / Math.max(mat.luma, 1)));
  const k = (c: number) => Math.min(1.25, Math.max(0.8, avg / Math.max(c, 1))) * exposure;
  const gains: [number, number, number] = [k(mat.r), k(mat.g), k(mat.b)];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let c = 0; c < 3; c++) for (let v = 0; v < 256; v++) lut[c * 256 + v] = v * gains[c];
  for (let i = 0; i < px.length; i += 4) { px[i] = lut[px[i]]; px[i + 1] = lut[256 + px[i + 1]]; px[i + 2] = lut[512 + px[i + 2]]; }
  return { applied: true, gains };
}

/* ------------------------------------------------------------------ 5. Frame choice */

export interface FrameMetrics { sharp: number; glare: number; edgeGlare: number; hasCard: boolean }

/**
 * Burst frame score: sharpness discounted by glare. Glare shares are fractions of card pixels
 * (typically 0..0.05), so 30x makes a 3% hot-spot cost about half the score. A frame with no
 * detected card is heavily penalised, as before.
 */
export function frameScore(m: FrameMetrics, glareWeight = 30): number {
  const base = m.hasCard ? m.sharp : m.sharp * 0.01;
  return base / (1 + glareWeight * (m.glare + m.edgeGlare));
}

/** Measure one gray frame over its detected card quad (same scale as the quad). */
export function measureFrame(g: Uint8Array, w: number, h: number, quad: Quad | null): FrameMetrics {
  if (!quad) return { sharp: laplacianVariance(g, w, h), glare: 0, edgeGlare: 0, hasCard: false };
  const xs = quad.map((p) => p.x), ys = quad.map((p) => p.y);
  const sharp = laplacianVariance(g, w, h, { x0: Math.min(...xs) | 0, y0: Math.min(...ys) | 0, x1: Math.max(...xs) | 0, y1: Math.max(...ys) | 0 });
  const light = analyseLighting(g, w, h, quad);
  return { sharp, glare: light.glare, edgeGlare: light.edgeGlare ?? 0, hasCard: true };
}

/** Index of the best frame (highest score). */
export function pickBest(metrics: FrameMetrics[]): number {
  let best = 0, bestScore = -1;
  metrics.forEach((m, i) => { const s = frameScore(m); if (s > bestScore) { bestScore = s; best = i; } });
  return best;
}

/* ------------------------------------------------------------------ Output encoding */

/** Browser only. JPEG-encode RGBA pixels (quality 0.95 for the listing image). */
export function encodeJpeg(px: Uint8ClampedArray, w: number, h: number, quality = 0.95): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(px as any, w, h), 0, 0);
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', quality))
    .finally(() => releaseCanvas(c));
}

/** Browser only. The untouched full-res still, kept so shots can be re-cropped later. */
export function encodeRaw(canvas: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('raw encode failed'))), 'image/jpeg', quality));
}

/** Browser only. AI-identification copy at 1260 px wide (was 800: too small for back text / slab labels). */
export async function blobToAiDataUri(blob: Blob, maxW = 1260, quality = 0.85): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const uri = c.toDataURL('image/jpeg', quality);
  releaseCanvas(c);
  return uri;
}

export { CARD_ASPECT };