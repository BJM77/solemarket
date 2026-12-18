/**
 * Detect N card quads in a single frame, at ANY angle (0°..90°).
 *
 * Pure TypeScript (no DOM / OffscreenCanvas dependency so it runs identically in Node/Vitest,
 * Web Workers, iOS Safari, Android Chrome, and Desktop).
 *
 * Pipeline:
 * 1. Bilinear/box downscale to <= 640px long edge for fast real-time preview (15+ FPS).
 * 2. Estimate background (calibrated mat RGB if provided, else median border luma + RGB fallback).
 * 3. Connected-components labeling across ALL foreground blobs (not just the single largest).
 * 4. Per-blob boundary -> convexHull -> maxAreaQuad -> orderCorners (rotation-robust at any angle).
 * 5. Filter by area fraction (3%..45%), card aspect (0.54..0.88), and bounding-box/IoU NMS.
 * 6. Scale quads back to full frame and run sub-pixel RANSAC edge refinement (`refineCorners`).
 * 7. Sort into deterministic reading order (top-to-bottom rows, left-to-right within each row).
 */
import { colourDistanceMap, toGray, type Background, type CalibratedMatColor } from '@/lib/autocard/detect';
import {
  convexHull,
  dist,
  maxAreaQuad,
  orderCorners,
  polygonArea,
  type Pt,
  type Quad,
} from '@/lib/autocard/geometry';
import { refineCorners } from '@/lib/autocard/refine';

export interface DetectedCard {
  /** 4 corners [TL, TR, BR, BL] in full-frame pixel space, ordered so [0]->[1] is the top short edge. */
  quad: Quad;
  /** Fraction of full frame covered by this card (0..1). */
  area: number;
  /** Width / height ratio of the card (~0.714 for standard sporting cards). */
  aspect: number;
  /** Clockwise rotation angle of the card's top edge in degrees (-90..90). */
  angleDeg: number;
  /** Detection confidence (0..1). */
  confidence: number;
  /** Reading-order index (0..N-1). */
  order: number;
}

export interface DetectMultiOptions {
  bg?: Background;
  mat?: CalibratedMatColor | null;
  minArea?: number;
  maxArea?: number;
  maxAnalysisEdge?: number;
}

const DEFAULT_MIN_AREA = 0.03;
const DEFAULT_MAX_AREA = 0.88;
const ASPECT_MIN = 0.53;
const ASPECT_MAX = 0.89;
const TARGET_ASPECT = 63 / 88; // ~0.716

export function quadCenter(q: Quad): Pt {
  return {
    x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4,
    y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4,
  };
}

export function quadAreaFraction(q: Quad, frameW: number, frameH: number): number {
  if (frameW <= 0 || frameH <= 0) return 0;
  return polygonArea(q) / (frameW * frameH);
}

/** Rotation-invariant shortSide / longSide aspect ratio. */
export function quadShortLongAspect(q: Quad): number {
  const pairA = (dist(q[0], q[1]) + dist(q[2], q[3])) / 2;
  const pairB = (dist(q[1], q[2]) + dist(q[3], q[0])) / 2;
  const hi = Math.max(pairA, pairB);
  return hi > 1e-6 ? Math.min(pairA, pairB) / hi : 0;
}

/** Bounding-box IoU overlap between two quads (0..1) for fast non-maximum suppression. */
export function quadsOverlap(a: Quad, b: Quad): number {
  const ax0 = Math.min(a[0].x, a[1].x, a[2].x, a[3].x);
  const ax1 = Math.max(a[0].x, a[1].x, a[2].x, a[3].x);
  const ay0 = Math.min(a[0].y, a[1].y, a[2].y, a[3].y);
  const ay1 = Math.max(a[0].y, a[1].y, a[2].y, a[3].y);

  const bx0 = Math.min(b[0].x, b[1].x, b[2].x, b[3].x);
  const bx1 = Math.max(b[0].x, b[1].x, b[2].x, b[3].x);
  const by0 = Math.min(b[0].y, b[1].y, b[2].y, b[3].y);
  const by1 = Math.max(b[0].y, b[1].y, b[2].y, b[3].y);

  const ix = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
  const iy = Math.max(0, Math.min(ay1, by1) - Math.max(ay0, by0));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (ax1 - ax0) * (ay1 - ay0));
  const areaB = Math.max(1, (bx1 - bx0) * (by1 - by0));
  return inter / Math.min(areaA, areaB);
}

function downscaleRgba(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  maxEdge: number
): { data: Uint8ClampedArray; sw: number; sh: number; scale: number } {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  if (scale >= 0.999) return { data: rgba, sw: w, sh: h, scale: 1 };
  const sw = Math.max(32, Math.round(w * scale));
  const sh = Math.max(32, Math.round(h * scale));
  const out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(h - 1, Math.floor(y / scale));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(w - 1, Math.floor(x / scale));
      const si = (sy * w + sx) * 4;
      const di = (y * sw + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = 255;
    }
  }
  return { data: out, sw, sh, scale };
}

function borderMedianLuma(g: Uint8Array, w: number, h: number): number {
  const vals: number[] = [];
  const step = Math.max(1, Math.floor(Math.min(w, h) / 40));
  for (let x = 0; x < w; x += step) {
    vals.push(g[x], g[(h - 1) * w + x]);
  }
  for (let y = 0; y < h; y += step) {
    vals.push(g[y * w], g[y * w + w - 1]);
  }
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1] ?? 128;
}

function buildForegroundMask(
  rgba: Uint8ClampedArray,
  gray: Uint8Array,
  w: number,
  h: number,
  bg: Background,
  mat?: CalibratedMatColor | null,
  threshold = 26
): Uint8Array {
  const mask = new Uint8Array(w * h);
  if (mat && mat.maskMode === 'colorDistance') {
    const cmap = colourDistanceMap(rgba, w, h, mat);
    const thr = mat.threshold ? Math.max(20, Math.min(60, Math.round(mat.threshold * 1.15))) : threshold;
    for (let i = 0; i < mask.length; i++) mask[i] = cmap[i] > thr ? 1 : 0;
  } else {
    const bgLuma = bg === 'white' ? 235 : bg === 'black' ? 25 : borderMedianLuma(gray, w, h);
    const isLightBg = bg === 'white' || (bg === 'auto' && bgLuma >= 128);
    for (let i = 0; i < mask.length; i++) {
      const diff = isLightBg ? bgLuma - gray[i] : gray[i] - bgLuma;
      mask[i] = Math.abs(gray[i] - bgLuma) > threshold || diff > threshold * 0.8 ? 1 : 0;
    }
  }

  // Also include strong edge gradients so dark-border cards (e.g. Origins / Noir on a dark mat)
  // keep their outer card/sleeve perimeter connected to the artwork.
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (mask[i]) continue;
      const gx = Math.abs(gray[i + 1] - gray[i - 1]);
      const gy = Math.abs(gray[i + w] - gray[i - w]);
      if (gx + gy > 32) mask[i] = 1;
    }
  }
  return mask;
}

function dilate3x3(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (mask[i] || mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w]) out[i] = 1;
    }
  }
  return out;
}

function erode3x3(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (mask[i] && mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]) out[i] = 1;
    }
  }
  return out;
}

/** Close dark interior artwork gaps (2x dilate -> 2x erode) then open 1x to separate adjacent cards. */
function cleanCardMask(mask: Uint8Array, w: number, h: number): Uint8Array {
  const closed = erode3x3(erode3x3(dilate3x3(dilate3x3(mask, w, h), w, h), w, h), w, h);
  return dilate3x3(erode3x3(closed, w, h), w, h);
}

interface RawCandidate {
  quad: Quad;
  confidence: number;
}

function extractCandidateQuadsFromMask(
  rawMask: Uint8Array,
  w: number,
  h: number,
  minPixels: number,
  maxPixels: number
): RawCandidate[] {
  const mask = cleanCardMask(rawMask, w, h);
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const candidates: RawCandidate[] = [];
  let cur = 0;
  const edgeMargin = 2;

  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    cur++;
    let sp = 0;
    let size = 0;
    let minY = h, maxY = 0, minX = w, maxX = 0;
    let touchesFrameEdge = false;

    stack[sp++] = s;
    label[s] = cur;

    while (sp > 0) {
      const i = stack[--sp];
      size++;
      const x = i % w;
      const y = (i / w) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x < edgeMargin || x >= w - edgeMargin || y < edgeMargin || y >= h - edgeMargin) {
        touchesFrameEdge = true;
      }

      if (x > 0 && mask[i - 1] && !label[i - 1]) { label[i - 1] = cur; stack[sp++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !label[i + 1]) { label[i + 1] = cur; stack[sp++] = i + 1; }
      if (i >= w && mask[i - w] && !label[i - w]) { label[i - w] = cur; stack[sp++] = i - w; }
      if (i < mask.length - w && mask[i + w] && !label[i + w]) { label[i + w] = cur; stack[sp++] = i + w; }
    }

    if (touchesFrameEdge || size < minPixels || size > maxPixels) continue;

    // Collect row-wise extreme boundary points of this component
    const pts: Pt[] = [];
    for (let y = minY; y <= maxY; y++) {
      let rowMin = -1;
      let rowMax = -1;
      const rowOff = y * w;
      for (let x = minX; x <= maxX; x++) {
        if (label[rowOff + x] === cur) {
          if (rowMin < 0) rowMin = x;
          rowMax = x;
        }
      }
      if (rowMin >= 0) {
        pts.push({ x: rowMin, y }, { x: rowMax + 1, y });
      }
    }

    const hull = convexHull(pts);
    const rawQuad = maxAreaQuad(hull);
    if (!rawQuad) continue;
    const ordered = orderCorners(rawQuad);
    if (!ordered) continue;

    const qArea = polygonArea(ordered);
    if (qArea < minPixels || qArea > maxPixels) continue;

    // Solidity: a rectangular card fills ~92-100% of its fitted quad; irregular clutter does not
    const solidity = Math.min(1, size / Math.max(1, qArea));
    if (solidity < 0.72) continue;

    const aspect = quadShortLongAspect(ordered);
    if (aspect < ASPECT_MIN || aspect > ASPECT_MAX) continue;

    const aspectScore = Math.max(0, 1 - Math.abs(aspect - TARGET_ASPECT) / 0.25);
    const confidence = Math.min(0.99, solidity * 0.55 + aspectScore * 0.45);
    candidates.push({ quad: ordered, confidence });
  }

  return candidates;
}

export function detectCardsInRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: DetectMultiOptions = {}
): DetectedCard[] {
  if (width < 64 || height < 64) return [];

  const maxEdge = opts.maxAnalysisEdge ?? 640;
  const minArea = opts.minArea ?? DEFAULT_MIN_AREA;
  const maxArea = opts.maxArea ?? DEFAULT_MAX_AREA;

  const { data: smallRgba, sw, sh, scale } = downscaleRgba(rgba, width, height, maxEdge);
  const smallGray = toGray(smallRgba, sw, sh);
  const totalSmall = sw * sh;
  const minPx = totalSmall * minArea;
  const maxPx = totalSmall * maxArea;

  const primaryMask = buildForegroundMask(smallRgba, smallGray, sw, sh, opts.bg ?? 'auto', opts.mat);
  let candidates = extractCandidateQuadsFromMask(primaryMask, sw, sh, minPx, maxPx);

  // Colour-distance fallback if luma alone found nothing (e.g. white-border card on pale desk)
  if (candidates.length === 0) {
    const cmap = colourDistanceMap(smallRgba, sw, sh, opts.mat);
    const cmask = new Uint8Array(sw * sh);
    for (let i = 0; i < cmap.length; i++) cmask[i] = cmap[i] > 30 ? 1 : 0;
    candidates = extractCandidateQuadsFromMask(cmask, sw, sh, minPx, maxPx);
  }

  // Non-maximum suppression (keep highest-confidence quad among overlapping detections)
  candidates.sort((a, b) => b.confidence - a.confidence);
  const kept: RawCandidate[] = [];
  for (const cand of candidates) {
    if (kept.some((k) => quadsOverlap(k.quad, cand.quad) > 0.3)) continue;
    kept.push(cand);
  }

  if (kept.length === 0) return [];

  // Scale back to full-frame coordinates and refine corners on full-res gray image
  const fullGray = scale < 0.999 ? toGray(rgba, width, height) : smallGray;
  const inv = 1 / scale;

  const refined: DetectedCard[] = [];
  for (const item of kept) {
    let q: Quad = item.quad.map((p) => ({ x: p.x * inv, y: p.y * inv })) as Quad;
    const ref = refineCorners(fullGray, width, height, q, { samples: 24, radiusFrac: 0.045 });
    if (ref.ok) {
      const ratio = polygonArea(ref.quad) / Math.max(1, polygonArea(q));
      const reordered = ratio >= 0.85 && ratio <= 1.18 ? orderCorners(ref.quad) : null;
      if (reordered) q = reordered;
    }

    const area = quadAreaFraction(q, width, height);
    const aspect = quadShortLongAspect(q);
    if (area < minArea || area > maxArea || aspect < ASPECT_MIN || aspect > ASPECT_MAX) continue;

    const angleDeg = Math.round((Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x) * 180) / Math.PI);
    refined.push({
      quad: q,
      area,
      aspect,
      angleDeg,
      confidence: item.confidence,
      order: 0,
    });
  }

  // Sort into reading order: group into horizontal row bands, then left-to-right
  const avgCardH =
    refined.length > 0
      ? refined.reduce((s, c) => s + (dist(c.quad[0], c.quad[3]) + dist(c.quad[1], c.quad[2])) / 2, 0) /
        refined.length
      : height * 0.25;
  const rowBand = Math.max(height * 0.18, avgCardH * 0.65);

  refined.sort((a, b) => {
    const ca = quadCenter(a.quad);
    const cb = quadCenter(b.quad);
    const rowA = Math.floor(ca.y / rowBand);
    const rowB = Math.floor(cb.y / rowBand);
    if (rowA !== rowB) return rowA - rowB;
    return ca.x - cb.x;
  });
  refined.forEach((c, i) => {
    c.order = i;
  });

  return refined;
}

export async function detectCardsInFrame(
  imageData: { data: Uint8ClampedArray; width: number; height: number },
  opts: DetectMultiOptions = {}
): Promise<DetectedCard[]> {
  return detectCardsInRgba(imageData.data, imageData.width, imageData.height, opts);
}
