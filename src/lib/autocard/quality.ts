/**
 * Capture quality engine (Phase 1). Pure, DOM-free, unit tested.
 *
 *   cardSharpness()  focus measured on the card only (never the table), plus corner patches.
 *   MotionMeter      whole-frame stillness between consecutive analysed frames.
 *   glareRegion()    where a reflection sits on the card, in words ("top-left").
 *   qualityScore()   one 0-100 score with plain-English reasons, shown to the seller.
 *   manualShotIssue() what is obviously wrong with a manual shot (blur / cut-off card).
 */
import { CARD_ASPECT, dist, quadAspect, type Pt, type Quad } from './geometry';
import { cornerSharpness } from './corner-sharpness';

/* ------------------------------------------------------------------ Sharpness */

export interface CardSharpness {
  /** Variance of the Laplacian over the card (its own edge included, the table excluded). */
  overall: number;
  /** Corner patch sharpness TL, TR, BR, BL. */
  corners: [number, number, number, number];
  /** Weakest corner patch: one soft corner is enough to spoil a listing photo. */
  min: number;
  /** min / centre patch (1 = corners as crisp as the middle). */
  cornerRatio: number;
  /** True when one corner is clearly softer than the rest of the card (micro motion blur / tilt). */
  cornerBlurry: boolean;
}

/** Point-in-convex-quad test (either winding). */
export function inQuad(q: Pt[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c !== 0) { const s = c > 0 ? 1 : -1; if (sign && s !== sign) return false; sign = s; }
  }
  return true;
}

/** Quad scaled about its centroid (k > 1 grows it). */
export function scaleAboutCentre(q: Quad, k: number): Quad {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
  return q.map((p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k })) as Quad;
}

/**
 * Laplacian variance over pixels inside `quad` only. The quad is grown by `grow` (share of its
 * size) so the card's own outline counts, but a busy table around a tilted card never does:
 * a sharp wood grain next to a blurry card no longer passes. `step` > 1 samples every n-th
 * pixel for speed on large frames.
 */
export function quadLaplacianVariance(g: Uint8Array, w: number, h: number, quad: Quad, grow = 0.03, step = 1): number {
  const q = grow ? scaleAboutCentre(quad, 1 + grow) : quad;
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  const x0 = Math.max(1, Math.floor(Math.min(...xs))), x1 = Math.min(w - 2, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(1, Math.floor(Math.min(...ys))), y1 = Math.min(h - 2, Math.ceil(Math.max(...ys)));
  let sum = 0, sum2 = 0, n = 0;
  for (let y = y0; y <= y1; y += step) {
    // Scanline span of the convex quad on this row (fast mask instead of a per-pixel test).
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      if ((a.y <= y && b.y >= y) || (b.y <= y && a.y >= y)) {
        const x = a.y === b.y ? Math.min(a.x, b.x) : a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
        const x2 = a.y === b.y ? Math.max(a.x, b.x) : x;
        lo = Math.min(lo, x); hi = Math.max(hi, x2);
      }
    }
    const xa = Math.max(x0, Math.ceil(lo)), xb = Math.min(x1, Math.floor(hi));
    for (let x = xa; x <= xb; x += step) {
      const i = y * w + x;
      const v = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i];
      sum += v; sum2 += v * v; n++;
    }
  }
  if (!n) return 0;
  const m = sum / n;
  return sum2 / n - m * m;
}

/** Card-only sharpness plus corner patches, on a (downscaled) gray frame. */
export function cardSharpness(g: Uint8Array, w: number, h: number, quad: Quad): CardSharpness {
  const big = w * h > 400_000; // full 640 px burst frames: sample every 2nd pixel
  const overall = quadLaplacianVariance(g, w, h, quad, 0.03, big ? 2 : 1);
  const cs = cornerSharpness(g, w, h, quad);
  return { overall, corners: cs.corners, min: cs.worst, cornerRatio: cs.ratio, cornerBlurry: cs.blurry };
}

/* ------------------------------------------------------------------ Stillness */

/** Thumbnail width used for frame differencing. */
export const MOTION_THUMB_W = 32;

/** Box-averaged gray thumbnail of an RGBA frame (MOTION_THUMB_W wide, aspect kept). */
export function motionThumb(rgba: Uint8ClampedArray, w: number, h: number, tw = MOTION_THUMB_W): { t: Float32Array; tw: number; th: number } {
  const th = Math.max(1, Math.round((tw * h) / w));
  const t = new Float32Array(tw * th), n = new Uint32Array(tw * th);
  // Sample every 2nd pixel: plenty for a 32 px thumbnail, half the cost.
  for (let y = 0; y < h; y += 2) {
    const ty = Math.min(th - 1, ((y * th) / h) | 0);
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4, k = ty * tw + Math.min(tw - 1, ((x * tw) / w) | 0);
      t[k] += (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) / 256; n[k]++;
    }
  }
  for (let k = 0; k < t.length; k++) t[k] = n[k] ? t[k] / n[k] : 0;
  return { t, tw, th };
}

/**
 * Mean absolute thumbnail change between two frames, with the overall brightness shift
 * removed (auto exposure and mains-light flicker change every pixel by about the same
 * amount; real movement changes edges). 0 = perfectly still. Roughly: 1-2 hand held and
 * steady, 4+ visibly moving.
 */
export function motionBetween(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || !a.length) return Number.NaN;
  let mean = 0;
  for (let i = 0; i < a.length; i++) mean += b[i] - a[i];
  mean /= a.length;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(b[i] - a[i] - mean);
  return s / a.length;
}

/** Stateful: feed every analysed frame, get its motion vs the previous one (NaN on the first). */
export class MotionMeter {
  private prev: Float32Array | null = null;
  private dims = '';
  reset() { this.prev = null; this.dims = ''; }
  update(rgba: Uint8ClampedArray, w: number, h: number): number {
    const { t, tw, th } = motionThumb(rgba, w, h);
    const key = `${tw}x${th}`;
    const m = this.prev && this.dims === key ? motionBetween(this.prev, t) : Number.NaN;
    this.prev = t; this.dims = key;
    return m;
  }
}

/* ------------------------------------------------------------------ Glare position */

/** "top-left", "top", "centre", ... from card coordinates (u, v in 0..1). */
export function glareRegion(at: { u: number; v: number } | undefined | null): string | null {
  if (!at) return null;
  const col = at.u < 1 / 3 ? 'left' : at.u > 2 / 3 ? 'right' : '';
  const row = at.v < 1 / 3 ? 'top' : at.v > 2 / 3 ? 'bottom' : '';
  if (row && col) return `${row}-${col}`;
  return row || col || 'centre';
}

/** Plain-English glare instruction, pointing at the reflection when we know where it is. */
export function glareMessage(at?: { u: number; v: number } | null, edge = false): string {
  const r = glareRegion(at);
  const where = r === 'centre' ? ' in the middle' : r ? ` ${r}` : '';
  return edge ? `Tilt slightly to remove glare on the edge${where}` : `Tilt slightly to remove glare${where}`;
}

/* ------------------------------------------------------------------ Score */

export const MSG = {
  noCard: 'Place a card inside the frame',
  clipped: 'Move back so the whole card is visible',
  closer: 'Move closer',
  back: 'Move back a little',
  centre: 'Centre the card in the frame',
  steady: 'Hold steady — capturing when sharp',
  level: 'Hold the phone flat above the card',
  dark: 'Need more light',
} as const;

export interface QualityInput {
  quad: Quad | null;
  width: number;
  height: number;
  clipped?: boolean;
  /** Card-only sharpness at analysis scale, and the gate's minimum. */
  sharp: number;
  minSharp: number;
  cornerBlurry?: boolean;
  /** quad area / frame area and the allowed band. */
  fill: number;
  minFill: number;
  maxFill: number;
  /** Card centre offset from the frame centre (fraction of frame size, the larger axis). */
  centreOffset?: number;
  maxCentreOffset?: number;
  glare?: number;
  edgeGlare?: number;
  glareAt?: { u: number; v: number };
  maxGlare: number;
  maxEdgeGlare: number;
  meanLuma?: number;
  minLuma?: number;
  /** MotionMeter value for this frame, and the allowed maximum. */
  motion?: number;
  maxMotion: number;
  /** Consecutive good frames so far, and how many capture needs. */
  stableFrames?: number;
  minStableFrames?: number;
}

export interface QualityReport {
  /** 0-100. 80+ captures, under 50 means something is clearly wrong. */
  score: number;
  parts: { sharpness: number; framing: number; glare: number; stability: number };
  /** Most important problem first. Empty when the shot is good. */
  reasons: string[];
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/**
 * One quality score from sharpness, framing/size, glare and stability, each 0..1 where 0.5
 * sits exactly on the gate threshold. Weighted 35 / 25 / 20 / 20. No card, or a card cut off
 * by the frame, caps the score at 20 whatever else is fine.
 */
export function qualityScore(i: QualityInput): QualityReport {
  const reasons: string[] = [];
  if (!i.quad) return { score: 0, parts: { sharpness: 0, framing: 0, glare: 0, stability: 0 }, reasons: [MSG.noCard] };
  // Sharpness: threshold -> 0.5, twice the threshold -> 1.
  let sharpness = clamp01(i.sharp / (2 * Math.max(1, i.minSharp)));
  if (i.cornerBlurry) sharpness = Math.min(sharpness, 0.4);
  // Framing: size inside the allowed band (best in the middle of it), centred, card shaped.
  const mid = (i.minFill + i.maxFill) / 2, half = (i.maxFill - i.minFill) / 2 || 1;
  const sizeS = i.fill < i.minFill ? 0.5 * clamp01(i.fill / i.minFill) : i.fill > i.maxFill ? 0.5 * clamp01(1 - (i.fill - i.maxFill) / (1 - i.maxFill || 1)) : 1 - 0.3 * Math.abs(i.fill - mid) / half;
  const off = i.centreOffset ?? 0, maxOff = i.maxCentreOffset ?? 0.12;
  const centreS = clamp01(1 - (0.5 * off) / maxOff);
  const aspectS = clamp01(1 - Math.abs(quadAspect(i.quad) - CARD_ASPECT) / 0.06);
  let framing = sizeS * 0.6 + centreS * 0.25 + aspectS * 0.15;
  if (i.clipped) framing = 0;
  // Glare: threshold -> 0.5.
  const gRatio = Math.max((i.glare ?? 0) / Math.max(1e-6, i.maxGlare), (i.edgeGlare ?? 0) / Math.max(1e-6, i.maxEdgeGlare));
  const glare = clamp01(1 - 0.5 * gRatio);
  // Stability: frame motion (threshold -> 0.5) and how far through the still-frame count we are.
  const motion = i.motion ?? 0;
  const still = Number.isFinite(motion) ? clamp01(1 - 0.5 * (motion / Math.max(1e-6, i.maxMotion))) : 0.5;
  const need = i.minStableFrames ?? 0;
  const held = need ? clamp01((i.stableFrames ?? 0) / need) : 1;
  const stability = still * (0.6 + 0.4 * held);

  if (i.clipped) reasons.push(MSG.clipped);
  else if (i.fill < i.minFill) reasons.push(MSG.closer);
  else if (i.fill > i.maxFill) reasons.push(MSG.back);
  if (!i.clipped && off > maxOff) reasons.push(MSG.centre);
  if (Number.isFinite(motion) && motion > i.maxMotion) reasons.push(MSG.steady);
  else if (i.sharp < i.minSharp || i.cornerBlurry) reasons.push(MSG.steady);
  if ((i.edgeGlare ?? 0) > i.maxEdgeGlare) reasons.push(glareMessage(i.glareAt, true));
  else if ((i.glare ?? 0) > i.maxGlare) reasons.push(glareMessage(i.glareAt));
  if (i.meanLuma !== undefined && i.minLuma !== undefined && i.meanLuma < i.minLuma) reasons.push(MSG.dark);

  let score = Math.round(100 * (0.35 * sharpness + 0.25 * framing + 0.2 * glare + 0.2 * stability));
  if (i.clipped) score = Math.min(score, 20);
  return { score, parts: { sharpness, framing, glare, stability }, reasons: [...new Set(reasons)] };
}

/* ------------------------------------------------------------------ Manual shutter */

/**
 * Card sharpness (cardSharpness().overall on the 640 px burst copy) below which a manual shot
 * is refused as obviously blurry. Deliberately low: on Ben's slab screenshot (already soft,
 * a photo of a phone screen) the card reads ~41, ~10 after a 1 px blur and ~4 after 2 px.
 * Only the clearly smeared shots are stopped, and a second tap keeps them anyway.
 */
export const MANUAL_MIN_SHARP = 6;
/** A second tap within this window keeps the shot anyway. */
export const MANUAL_OVERRIDE_MS = 8000;

export type ManualIssue = { kind: 'blurry' | 'clipped'; message: string } | null;

/** What is obviously wrong with a manual shot. No card found is not an issue (the seller is cropping by hand). */
export function manualShotIssue(o: { quad: Quad | null; clipped: boolean; sharp: number; minSharp?: number }): ManualIssue {
  if (o.quad && o.clipped) return { kind: 'clipped', message: 'Part of the card is cut off. Move back so the whole card is visible.' };
  if (o.quad && o.sharp < (o.minSharp ?? MANUAL_MIN_SHARP)) return { kind: 'blurry', message: 'That photo looks blurry. Hold steady and try again.' };
  return null;
}

/** Card side lengths (for tests and logging). */
export const quadSides = (q: Quad) => [dist(q[0], q[1]), dist(q[1], q[2]), dist(q[2], q[3]), dist(q[3], q[0])];
