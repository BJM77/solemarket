import { CARD_ASPECT, type Quad } from './geometry';
import type { Roi } from './ghost-guide';

/**
 * Guided card finder: the seller lines the card up with the on-screen 63:88 guide, so look for
 * the upright 63:88 rectangle whose four sides are all real straight edges inside the guide
 * area. Unlike the background blob, this does not need the card to contrast with the bench:
 * it finds a card inside a clear holder (one-touch, magnetic, toploader, slab) whose outer
 * plastic and dark base touch or overrun the guide, and a silver / holo border on a white
 * surface, from the card's own edge lines.
 *
 * Gray image in, quad in the same coordinates out (null when no four-sided card rectangle).
 */
export interface GuidedOptions {
  /** Allowed |width/height - 63/88|. */
  aspectTol?: number;
  /** Card height range as a share of the ROI height. */
  minHeightFrac?: number;
  /** Share of each side's pixels that must sit on an edge. */
  minCoverage?: number;
  /** Peaks kept per axis. */
  peaks?: number;
  /** Minimum band step (sum of 5 centred differences) for a pixel to count as edge. */
  stepThreshold?: number;
}

export interface GuidedRect { quad: Quad; score: number; coverage: number; aspect: number }

/** Indices of the strongest local maxima of `p` (non-max suppression over +-`sep`). */
function topPeaks(p: Float64Array, k: number, sep: number): number[] {
  const idx: number[] = [];
  for (let i = 1; i < p.length - 1; i++) if (p[i] >= p[i - 1] && p[i] >= p[i + 1] && p[i] > 0) idx.push(i);
  idx.sort((a, b) => p[b] - p[a]);
  const out: number[] = [];
  for (const i of idx) { if (out.every((j) => Math.abs(j - i) > sep)) out.push(i); if (out.length >= k) break; }
  return out.sort((a, b) => a - b);
}

export function findGuidedCard(g: Uint8Array, w: number, h: number, roi: Roi, opts: GuidedOptions = {}): GuidedRect | null {
  const aspectTol = opts.aspectTol ?? 0.035, minHFrac = opts.minHeightFrac ?? 0.45, minCov = opts.minCoverage ?? 0.75, K = opts.peaks ?? 16;
  const x0 = Math.max(2, roi.x0), y0 = Math.max(2, roi.y0), x1 = Math.min(w - 2, roi.x1), y1 = Math.min(h - 2, roi.y1);
  const rw = x1 - x0, rh = y1 - y0;
  if (rw < 24 || rh < 24) return null;
  // Signed gradients summed over a 5px band across the edge: a real card edge is a step with
  // the SAME sign all along its length (border vs plastic / bench), even if it drifts a pixel
  // or two (slight rotation). Lines in the artwork flip sign and cancel out.
  const R = 2, T = opts.stepThreshold ?? 10;
  const bx = new Float32Array(rw * rh), by = new Float32Array(rw * rh);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    let sx = 0, sy = 0;
    for (let d = -R; d <= R; d++) {
      const xx = x0 + x + d, yy = y0 + y + d, ir = (y0 + y) * w + xx, ic = yy * w + (x0 + x);
      if (xx >= 1 && xx < w - 1) sx += g[ir + 1] - g[ir - 1];
      if (yy >= 1 && yy < h - 1) sy += g[ic + w] - g[ic - w];
    }
    bx[y * rw + x] = sx; by[y * rw + x] = sy;
  }
  // Prefix sums: along columns for vertical sides, along rows for horizontal sides.
  const cS = new Float64Array((rh + 1) * rw), cP = new Int32Array((rh + 1) * rw), cN = new Int32Array((rh + 1) * rw);
  const rS = new Float64Array(rh * (rw + 1)), rP = new Int32Array(rh * (rw + 1)), rN = new Int32Array(rh * (rw + 1));
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const v = bx[y * rw + x], u = by[y * rw + x], k = (y + 1) * rw + x, kp = y * rw + x;
    cS[k] = cS[kp] + v; cP[k] = cP[kp] + (v >= T ? 1 : 0); cN[k] = cN[kp] + (v <= -T ? 1 : 0);
    const o = y * (rw + 1);
    rS[o + x + 1] = rS[o + x] + u; rP[o + x + 1] = rP[o + x] + (u >= T ? 1 : 0); rN[o + x + 1] = rN[o + x] + (u <= -T ? 1 : 0);
  }
  // Candidate edge positions: columns / rows with many same-sign edge hits.
  const P = new Float64Array(rw), Q = new Float64Array(rh);
  for (let x = 0; x < rw; x++) P[x] = Math.max(cP[rh * rw + x], cN[rh * rw + x]);
  for (let y = 0; y < rh; y++) Q[y] = Math.max(rP[y * (rw + 1) + rw], rN[y * (rw + 1) + rw]);
  const xs = topPeaks(P, K, 3), ys = topPeaks(Q, K, 3);
  // Side quality on the middle 80% of a segment (corners are rounded on real cards):
  // cov = share of the side that is a same-sign step, mean = average step strength.
  const vSide = (x: number, a: number, b: number) => {
    const m = Math.round((b - a) * 0.1); a += m; b -= m; const n = b - a;
    if (n <= 0) return { cov: 0, mean: 0 };
    return { cov: Math.max(cP[b * rw + x] - cP[a * rw + x], cN[b * rw + x] - cN[a * rw + x]) / n, mean: Math.abs(cS[b * rw + x] - cS[a * rw + x]) / n };
  };
  const hSide = (y: number, a: number, b: number) => {
    const m = Math.round((b - a) * 0.1); a += m; b -= m; const n = b - a, o = y * (rw + 1);
    if (n <= 0) return { cov: 0, mean: 0 };
    return { cov: Math.max(rP[o + b] - rP[o + a], rN[o + b] - rN[o + a]) / n, mean: Math.abs(rS[o + b] - rS[o + a]) / n };
  };
  type Cand = GuidedRect & { weak: number; area: number };
  const cands: Cand[] = [];
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const xl = xs[i], xr = xs[j], cw = xr - xl;
    for (let a = 0; a < ys.length; a++) for (let b = a + 1; b < ys.length; b++) {
      const yt = ys[a], yb = ys[b], ch = yb - yt;
      if (ch < rh * minHFrac) continue;
      const aspect = cw / ch;
      if (Math.abs(aspect - CARD_ASPECT) > aspectTol) continue;
      const sides = [vSide(xl, yt, yb), vSide(xr, yt, yb), hSide(yt, xl, xr), hSide(yb, xl, xr)];
      const cov = Math.min(...sides.map((s) => s.cov));
      if (cov < minCov) continue;
      const weak = Math.min(...sides.map((s) => s.mean));
      cands.push({
        quad: [{ x: x0 + xl, y: y0 + yt }, { x: x0 + xr, y: y0 + yt }, { x: x0 + xr, y: y0 + yb }, { x: x0 + xl, y: y0 + yb }],
        score: weak * cov, coverage: cov, aspect, weak, area: cw * ch,
      });
    }
  }
  if (!cands.length) return null;
  // Which rectangle is the card? Not simply the strongest: printed frames and name plates
  // inside the card are often crisper than the card's own edge. Not simply the biggest either:
  // a holder's outer plastic is bigger still. So: ignore rectangles hugging the guide-area
  // border (the holder / something running off the guide; the card sits inside the guide),
  // keep those whose edges are reasonably strong, and take the outermost. Near-ties in size
  // (card edge vs the holder base a few pixels below it) go to the truest 63:88.
  const mx = rw * 0.03, my = rh * 0.03;
  const inside = cands.filter((c) => {
    const [p0, , p2] = c.quad;
    return p0.x - x0 >= mx && x1 - p2.x >= mx && p0.y - y0 >= my && y1 - p2.y >= my;
  });
  if (!inside.length) return null;
  const bestScore = Math.max(...inside.map((c) => c.score));
  const real = inside.filter((c) => c.score >= bestScore * 0.5);
  const maxArea = Math.max(...real.map((c) => c.area));
  const top = real.filter((c) => c.area >= maxArea * 0.95);
  top.sort((p, q) => Math.abs(p.aspect - CARD_ASPECT) - Math.abs(q.aspect - CARD_ASPECT) || q.score - p.score);
  const { quad, score, coverage, aspect } = top[0];
  return { quad, score, coverage, aspect };
}
