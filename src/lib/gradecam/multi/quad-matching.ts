/**
 * Match back-side quads to front-side quads by spatial correspondence.
 *
 * - When `fronts.length === backs.length && fronts.length >= 2`, normalizes both
 *   centroid sets by their group center and mean spread (translation + scale
 *   invariance) before running the Hungarian O(n^3) solver. This handles real-world
 *   handheld camera drift (panning or slight zoom change between Fronts and Backs).
 * - Otherwise falls back to absolute frame-space matching so a missing card never
 *   skews the centroid and mis-pairs the rest of the batch.
 * - Flags `cameraShifted: true` whenever the group centroid moved > 15% of the
 *   shorter frame dimension so the UI can remind the seller to verify pairings.
 */
import type { Quad } from '@/lib/autocard/geometry';
import { quadAreaFraction, quadCenter } from './detect-multi';

export interface PairingResult {
  /** backIndex -> frontIndex. -1 means unmatched. */
  backToFront: number[];
  /** frontIndex -> backIndex. -1 means unmatched. */
  frontToBack: number[];
  /** Confidence 0..1 for each backIndex pairing. */
  confidence: number[];
  unmatchedBacks: number[];
  unmatchedFronts: number[];
  /** True when relative centroid+spread normalization was used. */
  usedRelativeNormalization: boolean;
  /** Group centroid shift between fronts and backs, as a fraction of min(W, H). */
  centroidShiftFraction: number;
  /** True when centroidShiftFraction > 0.15 (camera moved noticeably between shots). */
  cameraShifted: boolean;
}

export const MAX_FLIP_DISTANCE = 0.24; // 24% of shorter frame dimension (absolute fallback)
export const MAX_NORM_DISTANCE = 0.65; // normalized spread units (relative mode)
export const MAX_FLIP_AREA_DELTA = 0.4; // 40% area change tolerance across flip
export const CAMERA_SHIFT_WARN_THRESHOLD = 0.15;

function normalizeCentroids(
  centers: { x: number; y: number }[],
  minFrameDim: number
): { normalized: { x: number; y: number }[]; cx: number; cy: number; spread: number } {
  const n = centers.length;
  const cx = centers.reduce((s, c) => s + c.x, 0) / n;
  const cy = centers.reduce((s, c) => s + c.y, 0) / n;
  const spread =
    centers.reduce((s, c) => s + Math.hypot(c.x - cx, c.y - cy), 0) / n;
  const norm = Math.max(spread, minFrameDim * 0.1);
  return {
    normalized: centers.map((c) => ({ x: (c.x - cx) / norm, y: (c.y - cy) / norm })),
    cx,
    cy,
    spread,
  };
}

export function pairFrontsAndBacks(
  fronts: Quad[],
  backs: Quad[],
  frameWidth: number,
  frameHeight: number,
  maxDistance = MAX_FLIP_DISTANCE,
  maxAreaDelta = MAX_FLIP_AREA_DELTA
): PairingResult {
  if (fronts.length === 0 || backs.length === 0) {
    return {
      backToFront: new Array(backs.length).fill(-1),
      frontToBack: new Array(fronts.length).fill(-1),
      confidence: new Array(backs.length).fill(0),
      unmatchedBacks: backs.map((_, i) => i),
      unmatchedFronts: fronts.map((_, i) => i),
      usedRelativeNormalization: false,
      centroidShiftFraction: 0,
      cameraShifted: false,
    };
  }

  const minDim = Math.max(1, Math.min(frameWidth, frameHeight));
  const frontCenters = fronts.map(quadCenter);
  const backCenters = backs.map(quadCenter);
  const frontAreas = fronts.map((q) => Math.max(1e-6, quadAreaFraction(q, frameWidth, frameHeight)));
  const backAreas = backs.map((q) => Math.max(1e-6, quadAreaFraction(q, frameWidth, frameHeight)));

  const useRelative = fronts.length === backs.length && fronts.length >= 2;
  let centroidShiftFraction = 0;
  let cost: number[][];
  let confidenceScale = 0.45;

  if (useRelative) {
    const fNorm = normalizeCentroids(frontCenters, minDim);
    const bNorm = normalizeCentroids(backCenters, minDim);
    centroidShiftFraction = Number(
      (Math.hypot(bNorm.cx - fNorm.cx, bNorm.cy - fNorm.cy) / minDim).toFixed(3)
    );
    confidenceScale = 0.85;

    // Also normalize areas by group mean so slight zoom in/out doesn't penalize areaDelta
    const meanFArea = frontAreas.reduce((s, a) => s + a, 0) / frontAreas.length;
    const meanBArea = backAreas.reduce((s, a) => s + a, 0) / backAreas.length;

    cost = backs.map((_, i) =>
      fronts.map((__, j) => {
        const d = Math.hypot(
          bNorm.normalized[i].x - fNorm.normalized[j].x,
          bNorm.normalized[i].y - fNorm.normalized[j].y
        );
        const relFA = frontAreas[j] / Math.max(1e-6, meanFArea);
        const relBA = backAreas[i] / Math.max(1e-6, meanBArea);
        const areaDelta = Math.abs(relBA - relFA) / Math.max(relBA, relFA);
        if (d > MAX_NORM_DISTANCE || areaDelta > maxAreaDelta) return Infinity;
        return d + areaDelta * 0.35;
      })
    );
  } else {
    const fCx = frontCenters.reduce((s, c) => s + c.x, 0) / frontCenters.length;
    const fCy = frontCenters.reduce((s, c) => s + c.y, 0) / frontCenters.length;
    const bCx = backCenters.reduce((s, c) => s + c.x, 0) / backCenters.length;
    const bCy = backCenters.reduce((s, c) => s + c.y, 0) / backCenters.length;
    centroidShiftFraction = Number((Math.hypot(bCx - fCx, bCy - fCy) / minDim).toFixed(3));

    cost = backs.map((_, i) =>
      fronts.map((__, j) => {
        const d =
          Math.hypot(
            backCenters[i].x - frontCenters[j].x,
            backCenters[i].y - frontCenters[j].y
          ) / minDim;
        const areaDelta =
          Math.abs(backAreas[i] - frontAreas[j]) / Math.max(backAreas[i], frontAreas[j]);
        if (d > maxDistance || areaDelta > maxAreaDelta) return Infinity;
        return d + areaDelta * 0.45;
      })
    );
  }

  const rawBackToFront = hungarian(cost);
  const backToFront = rawBackToFront.map((fj, bi) =>
    fj >= 0 && fj < fronts.length && cost[bi][fj] < Infinity ? fj : -1
  );
  const frontToBack = new Array<number>(fronts.length).fill(-1);
  backToFront.forEach((fj, bi) => {
    if (fj >= 0) frontToBack[fj] = bi;
  });

  const confidence = backToFront.map((fj, bi) => {
    if (fj < 0) return 0;
    const c = cost[bi][fj];
    return Math.max(0.05, Math.min(1, Number((1 - c / confidenceScale).toFixed(2))));
  });

  return {
    backToFront,
    frontToBack,
    confidence,
    unmatchedBacks: backToFront.map((fj, i) => (fj < 0 ? i : -1)).filter((i) => i >= 0),
    unmatchedFronts: frontToBack.map((bi, i) => (bi < 0 ? i : -1)).filter((i) => i >= 0),
    usedRelativeNormalization: useRelative,
    centroidShiftFraction,
    cameraShifted: centroidShiftFraction > CAMERA_SHIFT_WARN_THRESHOLD,
  };
}

/** Dependency-free Hungarian algorithm for minimum-weight bipartite assignment (N <= 25). */
export function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  const m = cost[0]?.length ?? 0;
  if (n === 0 || m === 0) return [];

  const BIG = 1e6;
  const size = Math.max(n, m);
  const c = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (__, j) =>
      i < n && j < m && Number.isFinite(cost[i][j]) ? cost[i][j] : BIG
    )
  );

  const u = new Array<number>(size + 1).fill(0);
  const v = new Array<number>(size + 1).fill(0);
  const p = new Array<number>(size + 1).fill(0);
  const way = new Array<number>(size + 1).fill(0);

  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(size + 1).fill(Infinity);
    const used = new Array<boolean>(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const cur = c[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const result = new Array<number>(n).fill(-1);
  for (let j = 1; j <= size; j++) {
    const i = p[j];
    if (i >= 1 && i <= n && j <= m && c[i - 1][j - 1] < BIG) {
      result[i - 1] = j - 1;
    }
  }
  return result;
}
