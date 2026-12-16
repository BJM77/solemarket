import { detectCardRgba, toGray, type Background, type CalibratedMatColor, type Detection } from './detect';
import { polygonArea, type Quad } from './geometry';
import type { Roi } from './ghost-guide';
import { findGuidedCard } from './guided-rect';
import { isClipped, shapeCheck } from './validate';
import { refineCorners } from './refine';
import { analyseLighting, type Lighting } from './lighting';
import { REFINE_RADIUS_FRAC, type Sleeve } from './sleeve';
import { cardSharpness } from './quality';

export interface FrameAnalysis {
  d: Detection;
  light?: Lighting;
  /** Focus over the card only (the table around it never counts). */
  sharp: number;
  /** Weakest corner patch / centre patch, and whether one corner is clearly soft. */
  cornerRatio?: number;
  cornerBlurry?: boolean;
  /** Whole-frame change since the previous analysed frame (MotionMeter); NaN on the first. */
  motion?: number;
}

/** Copy the `roi` rectangle out of an RGBA frame. */
export function cropRgba(rgba: Uint8ClampedArray, w: number, roi: Roi): Uint8ClampedArray {
  const cw = roi.x1 - roi.x0, ch = roi.y1 - roi.y0;
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const src = ((roi.y0 + y) * w + roi.x0) * 4;
    out.set(rgba.subarray(src, src + cw * 4), y * cw * 4);
  }
  return out;
}

const offsetQuad = (q: Quad, dx: number, dy: number): Quad => q.map((p) => ({ x: p.x + dx, y: p.y + dy })) as Quad;

/**
 * Card detection limited to `roi` (the on-screen guide plus a margin), reported in full-frame
 * coordinates. Only pixels inside the ROI are searched; everything outside counts as plain
 * background, so fill/coverage keep their full-frame meaning for the gate. A card touching the
 * ROI border is `clipped`, so it is never auto-captured with an edge borrowed from outside.
 * Without an ROI (or a degenerate one) this is plain whole-frame detection.
 */
export function detectCardInRoi(rgba: Uint8ClampedArray, w: number, h: number, bg: Background, sleeve: Sleeve, roi?: Roi | null, g?: Uint8Array, mat?: CalibratedMatColor | null): Detection {
  const r = roi && roi.x1 - roi.x0 >= 16 && roi.y1 - roi.y0 >= 16 && !(roi.x0 <= 0 && roi.y0 <= 0 && roi.x1 >= w && roi.y1 >= h) ? roi : null;
  if (!r) return detectCardRgba(rgba, g ?? toGray(rgba, w, h), w, h, bg, 40, { sleeve, mat });
  const cw = r.x1 - r.x0, ch = r.y1 - r.y0;
  const crop = cropRgba(rgba, w, r);
  const d = detectCardRgba(crop, toGray(crop, cw, ch), cw, ch, bg, 40, { sleeve, trimBands: true, mat });
  const cropShare = (cw * ch) / (w * h);
  const out: Detection & { outer?: Quad } = {
    ...d,
    quad: d.quad ? offsetQuad(d.quad, r.x0, r.y0) : null,
    fill: d.quad ? polygonArea(d.quad) / (w * h) : 0,
    backgroundCoverage: 1 - (1 - d.backgroundCoverage) * cropShare,
    width: w, height: h,
  };
  const outer = (d as { outer?: Quad }).outer;
  if (outer) out.outer = offsetQuad(outer, r.x0, r.y0);
  // Also look for the card's own four edge lines in the guide. This finds a card in a holder
  // whose plastic / dark base touches the guide area, a silver or holo border that barely
  // differs from the bench (the blob then shrinks onto the artwork), a card whose rows were
  // trimmed as a band, and slab mode when the plastic outline cannot be separated.
  const gr = findGuidedCard(g ?? toGray(rgba, w, h), w, h, r);
  const blobOk = !!out.quad && !out.clipped && !shapeCheck(out.quad, { maxAngleDev: 8, maxOppositeRatio: 0.08, aspectTol: 0.04 });
  if (blobOk) {
    // A clean, card-shaped blob is the normal bare-card case. Keep it unless the edge search
    // found a card rectangle just around it (the blob stopped at a low-contrast border).
    const ratio = gr ? polygonArea(gr.quad) / polygonArea(out.quad!) : 0;
    const encloses = !!gr && ratio > 1.04 && ratio < 1.5 && out.quad!.every((p) => p.x >= gr.quad[0].x - 2 && p.x <= gr.quad[2].x + 2 && p.y >= gr.quad[0].y - 2 && p.y <= gr.quad[2].y + 2);
    if (!encloses) return out;
  }
  if (!gr) return out;
  const fill = polygonArea(gr.quad) / (w * h);
  return {
    ...out,
    quad: gr.quad,
    fill,
    // Everything outside the card counts as background (holder plastic included).
    backgroundCoverage: 1 - fill,
    // Judged on the card's own corners: all four inside the frame (and the ROI, by construction).
    clipped: isClipped(gr.quad, w, h, 0.01),
    // The band outside the card is holder plastic, not bench: the surround check does not apply.
    surround: undefined,
    ...(sleeve === 'hard' ? { nested: 'card' as const } : {}),
    guided: true,
  } as Detection;
}

/**
 * Per-frame preview analysis (gray, detect, preview-scale corner refinement, lighting and
 * sharpness). Pure, so it runs identically on the main thread or inside the detection worker.
 */
export function analyseFrame(rgba: Uint8ClampedArray, w: number, h: number, bg: Background, sleeve: Sleeve, roi?: Roi | null, mat?: CalibratedMatColor | null): FrameAnalysis {
  const g = toGray(rgba, w, h);
  const d = detectCardInRoi(rgba, w, h, bg, sleeve, roi, g, mat);
  if (d.quad) {
    // Line-fit corners even at preview scale so the tilt gate and outline are accurate.
    const r = refineCorners(g, w, h, d.quad, { samples: 24, radiusFrac: REFINE_RADIUS_FRAC[sleeve] });
    // Ignore refinements that collapse onto an inner rectangle (or, in hard-sleeve mode,
    // grow outward onto the plastic).
    const ratio = r.ok ? polygonArea(r.quad) / polygonArea(d.quad) : 0;
    if (r.ok && ratio >= 0.9 && (sleeve !== 'hard' || ratio <= 1.1)) d.quad = r.quad;
  }
  const light = d.quad ? analyseLighting(g, w, h, d.quad) : undefined;
  if (!d.quad) return { d, light, sharp: 0 };
  const cs = cardSharpness(g, w, h, d.quad);
  return { d, light, sharp: cs.overall, cornerRatio: cs.cornerRatio, cornerBlurry: cs.cornerBlurry };
}
