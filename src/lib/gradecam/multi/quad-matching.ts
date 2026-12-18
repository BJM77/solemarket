/**
 * Match back-side quads to front-side quads by spatial correspondence.
 *
 * When the seller flips each card in place, the card at (x, y) front-side sits
 * at approximately (x, y) back-side. Uses the Hungarian O(n^3) bipartite assignment
 * algorithm so adjacent cards are never greedily mis-paired, with strict distance
 * and area-delta guards that fail safely to `unmatched` if cards were shuffled.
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
}

export const MAX_FLIP_DISTANCE = 0.24; // 24% of shorter frame dimension
export const MAX_FLIP_AREA_DELTA = 0.38; // 38% area change tolerance across flip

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
    };
  }

  const norm = Math.max(1, Math.min(frameWidth, frameHeight));
  const frontCenters = fronts.map(quadCenter);
  const backCenters = backs.map(quadCenter);
  const frontAreas = fronts.map((q) => Math.max(1e-6, quadAreaFraction(q, frameWidth, frameHeight)));
  const backAreas = backs.map((q) => Math.max(1e-6, quadAreaFraction(q, frameWidth, frameHeight)));

  // Cost matrix: back i -> front j
  const cost: number[][] = backs.map((_, i) =>
    fronts.map((__, j) => {
      const d =
        Math.hypot(
          backCenters[i].x - frontCenters[j].x,
          backCenters[i].y - frontCenters[j].y
        ) / norm;
      const areaDelta =
        Math.abs(backAreas[i] - frontAreas[j]) / Math.max(backAreas[i], frontAreas[j]);
      if (d > maxDistance || areaDelta > maxAreaDelta) return Infinity;
      return d + areaDelta * 0.45;
    })
  );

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
    return Math.max(0.05, Math.min(1, Number((1 - c / 0.45).toFixed(2))));
  });

  return {
    backToFront,
    frontToBack,
    confidence,
    unmatchedBacks: backToFront.map((fj, i) => (fj < 0 ? i : -1)).filter((i) => i >= 0),
    unmatchedFronts: frontToBack.map((bi, i) => (bi < 0 ? i : -1)).filter((i) => i >= 0),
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
