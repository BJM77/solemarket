/**
 * Pure TypeScript 2x2 ("4-Up") bulk card photo splitter with opt-in per-quadrant
 * card detection and perspective straightening (warpQuad).
 *
 * - `getFourUpCropRects` stays pure and detector-free (the deterministic fallback).
 * - `splitFourUpPhoto` accepts an optional `detect` implementation; when provided,
 *   each slot is detected independently and perspective-warped into an exact 5:7
 *   output, falling back per-slot to the fixed rect when no quad is found.
 */

import { detectCardInRoi } from '@/lib/autocard/frame-analysis';
import type { Background } from '@/lib/autocard/detect';
import type { Quad } from '@/lib/autocard/geometry';
import { warpQuad } from '@/lib/autocard/warp';

export type SlotIndex = 0 | 1 | 2 | 3 | 4 | 5;
export type BulkGridLayout = '4up' | '6up' | 'row4' | 'col4';
export type PortraitTopSide = 'left' | 'right';

export const MIN_INPUT_DIMENSION = 200;
export const DEFAULT_CONFIDENCE_THRESHOLD = 0.65;
export const DEFAULT_OUTPUT_WIDTH = 1000;

export const SLOT_LABELS = [
  'Top Left (1)',
  'Top Right (2)',
  'Bottom Left (3)',
  'Bottom Right (4)',
] as const;

export const SLOT_LABELS_6UP = [
  'Top Left (1)',
  'Top Mid (2)',
  'Top Right (3)',
  'Bot Left (4)',
  'Bot Mid (5)',
  'Bot Right (6)',
] as const;

export const SLOT_LABELS_ROW4 = [
  'Card 1',
  'Card 2',
  'Card 3',
  'Card 4',
] as const;

export const SLOT_LABELS_COL4 = [
  'Top (1)',
  'Second (2)',
  'Third (3)',
  'Bottom (4)',
] as const;

export function getGridSlotLabels(layout: BulkGridLayout): readonly string[] {
  if (layout === '6up') return SLOT_LABELS_6UP;
  if (layout === 'row4') return SLOT_LABELS_ROW4;
  if (layout === 'col4') return SLOT_LABELS_COL4;
  return SLOT_LABELS;
}

export interface SlotCropRect {
  slot: SlotIndex;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedQuad {
  corners: Quad;
  confidence: number;
}

export interface FourUpQuadDetector {
  findQuad: (
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    rect: SlotCropRect
  ) => Promise<DetectedQuad | null> | DetectedQuad | null;
}

export interface SlotCropPlan {
  slot: SlotIndex;
  label: string;
  rect: SlotCropRect;
  quad: Quad | null;
  confidence: number;
  source: 'detected' | 'fallback';
  needsReview: boolean;
  outWidth: number;
  outHeight: number;
}

/**
 * Compute non-overlapping 5:7 crop rectangles arranged in a 2x2 ('4up') or 3x2 ('6up')
 * grid centered inside an image of size (width x height).
 * Returns [] if either dimension is below MIN_INPUT_DIMENSION.
 */
export function getGridCropRects(
  width: number,
  height: number,
  layout: BulkGridLayout = '4up'
): SlotCropRect[] {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < MIN_INPUT_DIMENSION ||
    height < MIN_INPUT_DIMENSION
  ) {
    return [];
  }

  const cols = layout === '6up' ? 3 : layout === 'row4' ? 4 : layout === 'col4' ? 1 : 2;
  const rows = layout === 'row4' ? 1 : layout === 'col4' ? 4 : 2;
  const labels = getGridSlotLabels(layout);

  const outerMarginX = Math.round(width * 0.04);
  const outerMarginY = Math.round(height * 0.04);
  const gutter = Math.max(4, Math.round(Math.min(width, height) * 0.025));

  const maxCellW = Math.floor((width - outerMarginX * 2 - gutter * (cols - 1)) / cols);
  const maxCellH = Math.floor((height - outerMarginY * 2 - gutter * (rows - 1)) / rows);

  // Standard sporting cards are 2.5" × 3.5" (5:7).
  // Portrait column ('col4') lays each 5:7 card sideways (7:5); all other layouts hold upright 5:7 cards.
  const targetAspect = layout === 'col4' ? 7 / 5 : 5 / 7;
  let cardW = maxCellW;
  let cardH = Math.round(cardW / targetAspect);
  if (cardH > maxCellH) {
    cardH = maxCellH;
    cardW = Math.round(cardH * targetAspect);
  }

  // Center the entire cols × rows card cluster inside the frame with uniform gutters.
  const totalW = cols * cardW + (cols - 1) * gutter;
  const totalH = rows * cardH + (rows - 1) * gutter;
  const startX = Math.floor((width - totalW) / 2);
  const startY = Math.floor((height - totalH) / 2);

  const rects: SlotCropRect[] = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rects.push({
        slot: idx as SlotIndex,
        label: labels[idx],
        x: startX + c * (cardW + gutter),
        y: startY + r * (cardH + gutter),
        width: cardW,
        height: cardH,
      });
      idx++;
    }
  }
  return rects;
}

/** Backwards-compatible alias for 2x2 ('4up') crop rectangles. */
export function getFourUpCropRects(width: number, height: number): SlotCropRect[] {
  return getGridCropRects(width, height, '4up');
}

/**
 * Resolve per-slot crop plans from geometry rects and optional per-slot detections.
 * - Detected quad (even low-confidence trapezoid): warp using detected quad; flag `needsReview`
 *   if `confidence < confidenceThreshold`.
 * - Null detection: fall back to the fixed rect and flag `needsReview: true` when detection was active.
 * - Output dimensions (`outWidth`, `outHeight`) are always integers derived from the rect's 5:7 aspect
 *   so detected and fallback crops share identical output dimensions.
 */
export function resolveFourUpSlotPlans(
  rects: SlotCropRect[],
  detections: (DetectedQuad | null)[] | null,
  confidenceThreshold = DEFAULT_CONFIDENCE_THRESHOLD,
  outWidth = DEFAULT_OUTPUT_WIDTH
): SlotCropPlan[] {
  return rects.map((rect, idx) => {
    const outHeight = Math.round(outWidth / (rect.width / rect.height));
    if (!detections) {
      return {
        slot: rect.slot,
        label: rect.label,
        rect,
        quad: null,
        confidence: 1,
        source: 'fallback',
        needsReview: false,
        outWidth,
        outHeight,
      };
    }

    const det = detections[idx] ?? null;
    if (det && det.corners.length === 4) {
      return {
        slot: rect.slot,
        label: rect.label,
        rect,
        quad: det.corners,
        confidence: det.confidence,
        source: 'detected',
        needsReview: det.confidence < confidenceThreshold,
        outWidth,
        outHeight,
      };
    }

    return {
      slot: rect.slot,
      label: rect.label,
      rect,
      quad: null,
      confidence: 0,
      source: 'fallback',
      needsReview: true,
      outWidth,
      outHeight,
    };
  });
}

/**
 * Default per-quadrant detector backed by AutoCard's `detectCardInRoi`.
 * TODO: move into `src/lib/autocard/` if a second bulk/import caller needs it.
 */
export function createAutocardQuadrantDetector(bg: Background = 'auto'): FourUpQuadDetector {
  return {
    findQuad(rgba, width, height, rect) {
      const padX = Math.round(rect.width * 0.15);
      const padY = Math.round(rect.height * 0.15);
      const roi = {
        x0: Math.max(0, rect.x - padX),
        y0: Math.max(0, rect.y - padY),
        x1: Math.min(width, rect.x + rect.width + padX),
        y1: Math.min(height, rect.y + rect.height + padY),
      };
      const d = detectCardInRoi(rgba, width, height, bg, 'none', roi);
      if (!d.quad) return null;
      const confidence = d.clipped ? 0.5 : Math.min(1, Math.max(0.4, d.fill || 0.75));
      return { corners: d.quad, confidence };
    },
  };
}

/**
 * Reverse each row horizontally when a seller flips the entire sheet left-to-right
 * like a page rather than flipping each card individually in place.
 * - 4up (2x2): [0,1, 2,3] -> [1,0, 3,2]
 * - 6up (3x2): [0,1,2, 3,4,5] -> [2,1,0, 5,4,3]
 */
export function mirrorGridSlots<T>(slots: T[], layout: BulkGridLayout): T[] {
  const cols = layout === '6up' ? 3 : 2;
  const out: T[] = [];
  for (let i = 0; i < slots.length; i += cols) {
    out.push(...slots.slice(i, i + cols).reverse());
  }
  return out;
}

export function mirrorFourUpSlots<T>(slots: [T, T, T, T]): [T, T, T, T] {
  return mirrorGridSlots(slots, '4up') as [T, T, T, T];
}

export interface SlicedCardImage {
  slot: SlotIndex;
  label: string;
  blob: Blob;
  previewUrl: string;
  confidence: number;
  source: 'detected' | 'fallback';
  needsReview: boolean;
  outWidth: number;
  outHeight: number;
}

export interface FailedSlotSlice {
  slot: SlotIndex;
  label: string;
  reason: string;
}

export interface SettledFourUpResult {
  fulfilled: SlicedCardImage[];
  failed: FailedSlotSlice[];
}

/**
 * Execute per-slot rendering with Promise.allSettled so one failed slot never
 * aborts the other three, while preserving exact slot attribution for failures.
 */
export async function settleFourUpSlices(
  plans: SlotCropPlan[],
  renderSlot: (plan: SlotCropPlan) => Promise<SlicedCardImage>
): Promise<SettledFourUpResult> {
  const settled = await Promise.allSettled(plans.map((plan) => renderSlot(plan)));
  const fulfilled: SlicedCardImage[] = [];
  const failed: FailedSlotSlice[] = [];

  settled.forEach((res, idx) => {
    const plan = plans[idx];
    if (res.status === 'fulfilled') {
      fulfilled.push(res.value);
    } else {
      failed.push({
        slot: plan.slot,
        label: plan.label,
        reason: res.reason instanceof Error ? res.reason.message : String(res.reason || 'Slice failed'),
      });
    }
  });

  return { fulfilled, failed };
}

export interface SplitFourUpOptions {
  layout?: BulkGridLayout;
  portraitTopSide?: PortraitTopSide;
  detect?: FourUpQuadDetector;
  confidenceThreshold?: number;
  outWidth?: number;
}

/**
 * Browser helper: slice a full-res multi-card photo into individual upright 5:7 JPEG Blobs.
 * Opt-in per-slot detection + perspective warp when `opts.detect` is supplied.
 * For `col4` (portrait single column), rotates the frame ±90° so cards are upright before
 * running 1×4 detection + warp, then preserves top-to-bottom slot ordering.
 */
export async function splitFourUpPhoto(
  sourceUrl: string,
  opts: SplitFourUpOptions = {}
): Promise<SlicedCardImage[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load bulk photo.'));
    img.src = sourceUrl;
  });

  const layout = opts.layout ?? '4up';
  const portraitTopSide: PortraitTopSide = opts.portraitTopSide ?? 'left';

  let workSource: HTMLImageElement | HTMLCanvasElement = img;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  let effectiveLayout: BulkGridLayout = layout;

  if (layout === 'col4') {
    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = img.naturalHeight;
    rotCanvas.height = img.naturalWidth;
    const rctx = rotCanvas.getContext('2d');
    if (rctx) {
      if (portraitTopSide === 'left') {
        rctx.translate(rotCanvas.width, 0);
        rctx.rotate(Math.PI / 2);
      } else {
        rctx.translate(0, rotCanvas.height);
        rctx.rotate(-Math.PI / 2);
      }
      rctx.drawImage(img, 0, 0);
      workSource = rotCanvas;
      sw = rotCanvas.width;
      sh = rotCanvas.height;
      effectiveLayout = 'row4';
    }
  }

  const rects = getGridCropRects(sw, sh, effectiveLayout);
  if (rects.length === 0) {
    throw new Error(`Photo is too small (minimum ${MIN_INPUT_DIMENSION}×${MIN_INPUT_DIMENSION}px).`);
  }

  // Draw full source once when detection is enabled so we have RGBA pixels for detect + warpQuad
  let srcRgba: Uint8ClampedArray | null = null;
  let detections: (DetectedQuad | null)[] | null = null;

  if (opts.detect) {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = sw;
    srcCanvas.height = sh;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (srcCtx) {
      srcCtx.drawImage(workSource, 0, 0, sw, sh);
      srcRgba = srcCtx.getImageData(0, 0, sw, sh).data;
      detections = [];
      for (const rect of rects) {
        try {
          detections.push(await opts.detect.findQuad(srcRgba, sw, sh, rect));
        } catch {
          detections.push(null);
        }
      }
    }
  }

  const plans = resolveFourUpSlotPlans(
    rects,
    detections,
    opts.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD,
    opts.outWidth ?? DEFAULT_OUTPUT_WIDTH
  );

  if (layout === 'col4') {
    const ordered = portraitTopSide === 'left' ? [...plans].reverse() : plans;
    ordered.forEach((p, idx) => {
      p.slot = idx as SlotIndex;
      p.label = SLOT_LABELS_COL4[idx];
    });
    plans.splice(0, plans.length, ...ordered);
  }

  const canvas = document.createElement('canvas');
  const { fulfilled } = await settleFourUpSlices(plans, async (plan): Promise<SlicedCardImage> => {
    canvas.width = plan.outWidth;
    canvas.height = plan.outHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.clearRect(0, 0, plan.outWidth, plan.outHeight);

    if (plan.source === 'detected' && plan.quad && srcRgba) {
      const warped = warpQuad(srcRgba, sw, sh, plan.quad, plan.outWidth, plan.outHeight);
      const imgData = ctx.createImageData(plan.outWidth, plan.outHeight);
      imgData.data.set(warped);
      ctx.putImageData(imgData, 0, 0);
    } else {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        workSource,
        plan.rect.x,
        plan.rect.y,
        plan.rect.width,
        plan.rect.height,
        0,
        0,
        plan.outWidth,
        plan.outHeight
      );
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed to encode ${plan.label}.`))),
        'image/jpeg',
        0.9
      );
    });

    return {
      slot: plan.slot,
      label: plan.label,
      blob,
      previewUrl: URL.createObjectURL(blob),
      confidence: plan.confidence,
      source: plan.source,
      needsReview: plan.needsReview,
      outWidth: plan.outWidth,
      outHeight: plan.outHeight,
    };
  });

  if (fulfilled.length === 0) {
    throw new Error('Failed to slice any cards from this photo.');
  }
  return fulfilled;
}
