import { detectCardRgba, laplacianVariance, toGray, type Background, type Detection } from './detect';
import { polygonArea, type Quad } from './geometry';
import type { Roi } from './ghost-guide';
import { refineCorners } from './refine';
import { analyseLighting, type Lighting } from './lighting';
import { REFINE_RADIUS_FRAC, type Sleeve } from './sleeve';

export interface FrameAnalysis { d: Detection; light?: Lighting; sharp: number }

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
export function detectCardInRoi(rgba: Uint8ClampedArray, w: number, h: number, bg: Background, sleeve: Sleeve, roi?: Roi | null, g?: Uint8Array): Detection {
  const r = roi && roi.x1 - roi.x0 >= 16 && roi.y1 - roi.y0 >= 16 && !(roi.x0 <= 0 && roi.y0 <= 0 && roi.x1 >= w && roi.y1 >= h) ? roi : null;
  if (!r) return detectCardRgba(rgba, g ?? toGray(rgba, w, h), w, h, bg, 40, { sleeve });
  const cw = r.x1 - r.x0, ch = r.y1 - r.y0;
  const crop = cropRgba(rgba, w, r);
  const d = detectCardRgba(crop, toGray(crop, cw, ch), cw, ch, bg, 40, { sleeve, trimBands: true });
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
  return out;
}

/**
 * Per-frame preview analysis (gray, detect, preview-scale corner refinement, lighting and
 * sharpness). Pure, so it runs identically on the main thread or inside the detection worker.
 */
export function analyseFrame(rgba: Uint8ClampedArray, w: number, h: number, bg: Background, sleeve: Sleeve, roi?: Roi | null): FrameAnalysis {
  const g = toGray(rgba, w, h);
  const d = detectCardInRoi(rgba, w, h, bg, sleeve, roi, g);
  if (d.quad) {
    // Line-fit corners even at preview scale so the tilt gate and outline are accurate.
    const r = refineCorners(g, w, h, d.quad, { samples: 24, radiusFrac: REFINE_RADIUS_FRAC[sleeve] });
    // Ignore refinements that collapse onto an inner rectangle (or, in hard-sleeve mode,
    // grow outward onto the plastic).
    const ratio = r.ok ? polygonArea(r.quad) / polygonArea(d.quad) : 0;
    if (r.ok && ratio >= 0.9 && (sleeve !== 'hard' || ratio <= 1.1)) d.quad = r.quad;
  }
  const light = d.quad ? analyseLighting(g, w, h, d.quad) : undefined;
  let sharp = 0;
  if (d.quad) {
    const xs = d.quad.map((p) => p.x), ys = d.quad.map((p) => p.y);
    sharp = laplacianVariance(g, w, h, { x0: Math.min(...xs) | 0, y0: Math.min(...ys) | 0, x1: Math.max(...xs) | 0, y1: Math.max(...ys) | 0 });
  }
  return { d, light, sharp };
}
