/**
 * Per-card perspective rectification + BQI scoring for GradeCam multi-card capture.
 *
 * Rectifies each angled card at high resolution (1000×1400 5:7 standard card ratio,
 * preserving +2mm edge bleed via expandQuad) before computing sharpness & glare so
 * planar card rotation on the desk is never penalized, while extreme oblique perspective
 * skew (> 0.6) caps BQI at 75 with an honest explanation.
 */
import { expandQuad } from '@/lib/autocard/capture-frame';
import { dist, orderCorners, type Quad } from '@/lib/autocard/geometry';
import { warpQuad } from '@/lib/autocard/warp';
import {
  bandForComposite,
  computeBqi,
  extractRectifiedMetrics,
  type BqiBreakdown,
  type FrameMetrics,
} from '../quality-score';

export const RECTIFIED_WIDTH = 1000;
export const RECTIFIED_HEIGHT = 1400; // 5:7 standard sporting card

export interface CardQuality {
  quadIndex: number;
  metrics: FrameMetrics;
  bqi: BqiBreakdown;
  /** 0 = flat top-down rectangle, 1 = steep oblique trapezoid. */
  perspectiveSkew: number;
}

export interface AssessedCardResult {
  quality: CardQuality;
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Compare opposite edge lengths of an ordered [TL, TR, BR, BL] quad.
 * Planar rotation on a flat table keeps opposite sides equal (skew ≈ 0);
 * steep camera tilt foreshortens the far edge relative to the near edge.
 */
export function computePerspectiveSkew(quad: Quad): number {
  const q = orderCorners(quad) ?? quad;
  const top = Math.max(1e-6, dist(q[0], q[1]));
  const bottom = Math.max(1e-6, dist(q[3], q[2]));
  const left = Math.max(1e-6, dist(q[0], q[3]));
  const right = Math.max(1e-6, dist(q[1], q[2]));
  const hRatio = Math.max(top, bottom) / Math.min(top, bottom);
  const vRatio = Math.max(left, right) / Math.min(left, right);
  const skew = Math.max(0, Math.max(hRatio, vRatio) - 1);
  return Math.min(1, Number(skew.toFixed(3)));
}

export function scoreRectifiedBuffer(
  rectifiedRgba: Uint8ClampedArray,
  outW: number,
  outH: number,
  sourceQuad: Quad,
  quadIndex: number
): CardQuality {
  const ordered = orderCorners(sourceQuad) ?? sourceQuad;
  const skew = computePerspectiveSkew(ordered);
  const metrics = extractRectifiedMetrics(rectifiedRgba, outW, outH, ordered);
  const bqi = computeBqi(metrics);

  if (skew > 0.6) {
    bqi.composite = Math.min(bqi.composite, 75);
    bqi.reasons.unshift(
      'Card was shot at a steep oblique angle — move closer to a top-down view for sharper far edges.'
    );
    bqi.band = bandForComposite(bqi.composite);
  }

  return {
    quadIndex,
    metrics,
    bqi,
    perspectiveSkew: skew,
  };
}

async function encodeRgbaToJpegBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  quality = 0.92
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode rectified card JPEG.'))),
      'image/jpeg',
      quality
    );
  });
}

export async function assessAndRectifyCard(
  frame: { data: Uint8ClampedArray; width: number; height: number },
  quad: Quad,
  quadIndex: number,
  outW = RECTIFIED_WIDTH,
  outH = RECTIFIED_HEIGHT
): Promise<AssessedCardResult> {
  const ordered = orderCorners(quad) ?? quad;
  // Add ~2mm bleed around the card edges (93×69mm capture frame) just like AutoCard
  const expanded = expandQuad(ordered, { frameW: frame.width, frameH: frame.height });
  const warped = warpQuad(frame.data, frame.width, frame.height, expanded, outW, outH);
  const quality = scoreRectifiedBuffer(warped, outW, outH, ordered, quadIndex);
  const blob = await encodeRgbaToJpegBlob(warped, outW, outH, 0.92);
  return { quality, blob, width: outW, height: outH };
}
