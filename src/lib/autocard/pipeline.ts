import { detectCard, type Background } from './detect';
import { polygonArea, type Quad } from './geometry';
import { refineCorners, verifyAndCorrect } from './refine';
import { scaleQuad } from './warp';
import { REFINE_RADIUS_FRAC, type Sleeve } from './sleeve';
import type { Roi } from './ghost-guide';

/** Box-downscale a gray image by an integer-free factor (area average, nearest bins). */
export function downscaleGray(g: Uint8Array, w: number, h: number, ow: number): { g: Uint8Array; w: number; h: number } {
  const oh = Math.max(1, Math.round((h * ow) / w));
  const out = new Uint8Array(ow * oh);
  const sx = w / ow, sy = h / oh;
  for (let y = 0; y < oh; y++) {
    const ya = Math.floor(y * sy), yb = Math.max(ya + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < ow; x++) {
      const xa = Math.floor(x * sx), xb = Math.max(xa + 1, Math.floor((x + 1) * sx));
      let s = 0, n = 0;
      for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) { s += g[yy * w + xx]; n++; }
      out[y * ow + x] = s / n;
    }
  }
  return { g: out, w: ow, h: oh };
}

export interface Located { quad: Quad; refined: boolean; verifyError: number; aspect: number }

/**
 * Full-resolution card location: coarse detect on a ~320px copy, then fit edge lines
 * on the full-res image and verify/correct the rectified result.
 * In 'hard' sleeve mode the coarse quad is the card INSIDE the plastic (detect.ts), and the
 * edge search stays tight and may not grow outward, so a plastic edge can never replace
 * a card edge on one side.
 */
export function locateCard(g: Uint8Array, w: number, h: number, bg: Background = 'auto', hint?: Quad | null, analysisW = 320, sleeve: Sleeve = 'none', roiFor?: (w: number, h: number) => Roi): Located | null {
  let coarse = hint ?? null;
  if (!coarse) {
    const small = downscaleGray(g, w, h, Math.min(analysisW, w));
    // Optional search area (the on-screen guide), in the small image's coordinates.
    const r = roiFor?.(small.w, small.h);
    const cw = r ? r.x1 - r.x0 : small.w, ch = r ? r.y1 - r.y0 : small.h;
    let sg = small.g;
    if (r) { sg = new Uint8Array(cw * ch); for (let y = 0; y < ch; y++) sg.set(small.g.subarray((r.y0 + y) * small.w + r.x0, (r.y0 + y) * small.w + r.x0 + cw), y * cw); }
    const d = detectCard(sg, cw, ch, bg, 40, { sleeve, trimBands: !!r });
    if (!d.quad || (r && d.clipped)) return null;
    const q = r ? (d.quad.map((p) => ({ x: p.x + r.x0, y: p.y + r.y0 })) as Quad) : d.quad;
    coarse = scaleQuad(q, w / small.w, h / small.h);
  }
  const hard = sleeve === 'hard';
  // Two passes: the first pulls the cut-corner quad onto the edges, the second tightens.
  let r = refineCorners(g, w, h, coarse, { radiusFrac: REFINE_RADIUS_FRAC[sleeve] });
  if (r.ok) { const r2 = refineCorners(g, w, h, r.quad, { radius: Math.max(4, Math.min(w, h) * 0.006) }); if (r2.ok) r = r2; }
  // Never let refinement shrink onto an inner rectangle (artwork / text box) that sits
  // inside the outer card blob: a refined quad much smaller than the blob is rejected.
  // In hard mode it also may not grow outward onto the plastic outline.
  const coarseArea = polygonArea(coarse);
  // The guard is tight (5% of area, ~2.5% per side) so a refined edge can never creep further
  // inside the card than the 2 mm capture bleed covers; past that the outer blob quad is kept.
  const minShare = hard ? 0.9 : 0.95;
  const shrunk = (q: Quad) => polygonArea(q) < coarseArea * minShare || (hard && polygonArea(q) > coarseArea * 1.1);
  const refinedOk = r.ok && !shrunk(r.quad);
  const base = refinedOk ? r.quad : coarse;
  const v = verifyAndCorrect(g, w, h, base, hard ? { searchFrac: 0.4 } : {});
  if (shrunk(v.quad)) return { quad: base, refined: refinedOk, verifyError: Number.NaN, aspect: Number.NaN };
  return { quad: v.quad, refined: refinedOk, verifyError: v.error, aspect: v.aspect };
}
