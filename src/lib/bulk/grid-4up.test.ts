import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIDENCE_THRESHOLD,
  getFourUpCropRects,
  getGridCropRects,
  MIN_INPUT_DIMENSION,
  mirrorFourUpSlots,
  mirrorGridSlots,
  resolveFourUpSlotPlans,
  settleFourUpSlices,
  SLOT_LABELS,
  type DetectedQuad,
} from './grid-4up';

describe('getFourUpCropRects (table-driven geometry)', () => {
  it.each([
    ['landscape 4:3', 4000, 3000],
    ['landscape 16:9', 3840, 2160],
    ['portrait 3:4', 3000, 4000],
    ['square', 2000, 2000],
    ['odd dimensions', 1999, 1337],
  ])('returns 4 non-overlapping 5:7 rects for %s (%dx%d)', (_label, w, h) => {
    const rects = getFourUpCropRects(w, h);
    expect(rects).toHaveLength(4);

    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(w);
      expect(r.y + r.height).toBeLessThanOrEqual(h);
      expect(r.width / r.height).toBeCloseTo(5 / 7, 1);
    }

    expect(rects[0].x + rects[0].width).toBeLessThan(rects[1].x);
    expect(rects[0].y + rects[0].height).toBeLessThan(rects[2].y);
  });

  it('rejects tiny inputs below MIN_INPUT_DIMENSION', () => {
    expect(getFourUpCropRects(MIN_INPUT_DIMENSION - 1, 1000)).toEqual([]);
    expect(getFourUpCropRects(1000, MIN_INPUT_DIMENSION - 1)).toEqual([]);
    expect(getFourUpCropRects(0, 0)).toEqual([]);
  });
});

describe('resolveFourUpSlotPlans (detection contract)', () => {
  const rects = getFourUpCropRects(4000, 3000);
  const perfectQuad: DetectedQuad = {
    corners: [
      { x: 100, y: 100 },
      { x: 900, y: 100 },
      { x: 900, y: 1220 },
      { x: 100, y: 1220 },
    ],
    confidence: 0.92,
  };
  const tiltedQuad: DetectedQuad = {
    corners: [
      { x: 2100, y: 120 },
      { x: 2920, y: 90 },
      { x: 2950, y: 1210 },
      { x: 2130, y: 1240 },
    ],
    confidence: 0.78,
  };
  const lowConfidenceQuad: DetectedQuad = {
    corners: [
      { x: 2100, y: 1600 },
      { x: 2900, y: 1620 },
      { x: 2880, y: 2700 },
      { x: 2080, y: 2680 },
    ],
    confidence: DEFAULT_CONFIDENCE_THRESHOLD - 0.15,
  };

  it('handles (i) perfect quad, (ii) tilted quad, (iii) null, and (iv) below-threshold confidence per slot', () => {
    const plans = resolveFourUpSlotPlans(rects, [
      perfectQuad,
      tiltedQuad,
      null,
      lowConfidenceQuad,
    ]);

    // (i) Perfect quad -> detected, no review needed
    expect(plans[0].source).toBe('detected');
    expect(plans[0].needsReview).toBe(false);

    // (ii) Tilted quad above threshold -> detected, no review needed
    expect(plans[1].source).toBe('detected');
    expect(plans[1].needsReview).toBe(false);

    // (iii) Null detection -> fallback, flagged for review
    expect(plans[2].source).toBe('fallback');
    expect(plans[2].needsReview).toBe(true);

    // (iv) Low-confidence trapezoid -> warp anyway (detected) AND flag for review
    expect(plans[3].source).toBe('detected');
    expect(plans[3].needsReview).toBe(true);
  });

  it('produces identical integer output dimensions for detected and fallback crops', () => {
    const fallbackPlans = resolveFourUpSlotPlans(rects, null);
    const detectedPlans = resolveFourUpSlotPlans(rects, [
      perfectQuad,
      tiltedQuad,
      null,
      lowConfidenceQuad,
    ]);

    for (let i = 0; i < 4; i++) {
      expect(Number.isInteger(detectedPlans[i].outWidth)).toBe(true);
      expect(Number.isInteger(detectedPlans[i].outHeight)).toBe(true);
      expect(detectedPlans[i].outWidth).toBe(fallbackPlans[i].outWidth);
      expect(detectedPlans[i].outHeight).toBe(fallbackPlans[i].outHeight);
    }
  });
});

describe('settleFourUpSlices (partial-failure contract)', () => {
  it('fulfills 3 slots with distinct previewUrls and attributes slot 2 rejection cleanly', async () => {
    const rects = getFourUpCropRects(4000, 3000);
    const plans = resolveFourUpSlotPlans(rects, null);

    const { fulfilled, failed } = await settleFourUpSlices(plans, async (plan) => {
      if (plan.slot === 2) {
        throw new Error('Canvas encode failed on slot 2');
      }
      return {
        slot: plan.slot,
        label: plan.label,
        blob: new Blob(['ok'], { type: 'image/jpeg' }),
        previewUrl: `blob:slot-${plan.slot}`,
        confidence: plan.confidence,
        source: plan.source,
        needsReview: plan.needsReview,
        outWidth: plan.outWidth,
        outHeight: plan.outHeight,
      };
    });

    expect(fulfilled).toHaveLength(3);
    expect(fulfilled.map((f) => f.slot)).toEqual([0, 1, 3]);
    expect(fulfilled.some((f) => f.slot === 2)).toBe(false);

    // Distinct object URLs per fulfilled slot
    const uniqueUrls = new Set(fulfilled.map((f) => f.previewUrl));
    expect(uniqueUrls.size).toBe(3);

    // Rejection attributed to slot 2 with exported SLOT_LABELS name
    expect(failed).toHaveLength(1);
    expect(failed[0].slot).toBe(2);
    expect(failed[0].label).toBe(SLOT_LABELS[2]);
    expect(failed[0].reason).toContain('slot 2');
  });
});

describe('mirrorFourUpSlots & 6-up grid', () => {
  it('swaps left and right columns for page-flipped 4-up back sheets', () => {
    expect(mirrorFourUpSlots(['A', 'B', 'C', 'D'])).toEqual(['B', 'A', 'D', 'C']);
  });

  it('returns 6 non-overlapping 5:7 rects for 6-up (3x2) and mirrors rows cleanly', () => {
    const rects = getGridCropRects(4000, 3000, '6up');
    expect(rects).toHaveLength(6);
    expect(rects[0].x + rects[0].width).toBeLessThan(rects[1].x);
    expect(rects[1].x + rects[1].width).toBeLessThan(rects[2].x);
    expect(rects[0].y + rects[0].height).toBeLessThan(rects[3].y);
    expect(mirrorGridSlots(['A', 'B', 'C', 'D', 'E', 'F'], '6up')).toEqual([
      'C', 'B', 'A', 'F', 'E', 'D',
    ]);
  });

  it.each([
    ['row4 in landscape 16:9', 1920, 1080, 'row4' as const, 5 / 7],
    ['row4 in portrait 9:16', 1080, 1920, 'row4' as const, 5 / 7],
    ['col4 in portrait 9:16', 1080, 1920, 'col4' as const, 7 / 5],
    ['col4 in landscape 16:9', 1920, 1080, 'col4' as const, 7 / 5],
  ])('locks exact standard 5:7 sporting-card proportions for %s', (_label, w, h, layout, expectedAspect) => {
    const rects = getGridCropRects(w, h, layout);
    expect(rects).toHaveLength(4);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(w);
      expect(r.y + r.height).toBeLessThanOrEqual(h);
      expect(r.width / r.height).toBeCloseTo(expectedAspect, 2);
    }
  });
});
