/**
 * Pure TypeScript helpers for Lock Stage ("Fixed-Stage Batch Scanner").
 *
 * 1. Two-tap calibration: user taps Top-Left and Bottom-Right of a test card
 *    on the live camera feed -> computes a normalized 0..1 crop box with a
 *    ~2mm bleed margin on every side.
 * 2. Motion-settle trigger: compares consecutive grayscale patches inside the
 *    locked box so the camera snaps automatically when a card is swapped in
 *    and holds still (zero edge detection, works on black/white/holo/slabs).
 * 3. Batch pairing: pairs All-Fronts [1..N] with All-Backs [1..N] (or reversed
 *    [N..1] when a stack is flipped over in one motion).
 */

export interface NormPoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface StageBox {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

const STORAGE_KEY = 'benched:lock-stage-box:v2';
export const STANDARD_CARD_ASPECT = 5 / 7;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Build a normalized 0..1 StageBox from two tapped opposite corners,
 * expanding by `bleedFrac` (default 3% ≈ 2mm on a 65x89mm card) on each side.
 */
export function buildStageBoxFromTwoTaps(
  p1: NormPoint,
  p2: NormPoint,
  bleedFrac = 0.03
): StageBox {
  const x0 = Math.min(clamp01(p1.x), clamp01(p2.x));
  const x1 = Math.max(clamp01(p1.x), clamp01(p2.x));
  const y0 = Math.min(clamp01(p1.y), clamp01(p2.y));
  const y1 = Math.max(clamp01(p1.y), clamp01(p2.y));

  const rawW = Math.max(0.05, x1 - x0);
  const rawH = Math.max(0.05, y1 - y0);
  const padX = rawW * bleedFrac;
  const padY = rawH * bleedFrac;

  const bx0 = clamp01(x0 - padX);
  const by0 = clamp01(y0 - padY);
  const bx1 = clamp01(x1 + padX);
  const by1 = clamp01(y1 + padY);

  return {
    x: bx0,
    y: by0,
    width: Math.max(0.05, bx1 - bx0),
    height: Math.max(0.05, by1 - by0),
  };
}

/**
 * Compute a centered normalized StageBox whose pixel dimensions on a (vidW × vidH) sensor
 * match a standard 5:7 sporting card and fit comfortably inside an object-cover viewport
 * of aspect `viewportAspect` (e.g. 3/4 portrait booth or 4/3 wide table).
 */
export function centeredCardStageBox(
  vidW: number,
  vidH: number,
  viewportAspect = 3 / 4,
  fillFrac = 0.78,
  cardAspect = STANDARD_CARD_ASPECT
): StageBox {
  if (vidW <= 0 || vidH <= 0) {
    return { x: 0.15, y: 0.11, width: 0.7, height: 0.78 };
  }
  const sensorAspect = vidW / vidH;
  const visW = sensorAspect > viewportAspect ? vidH * viewportAspect : vidW;
  const visH = sensorAspect > viewportAspect ? vidH : vidW / viewportAspect;

  const clampedFill = Math.max(0.4, Math.min(0.92, fillFrac));
  let cardH = visH * clampedFill;
  let cardW = cardH * cardAspect;
  if (cardW > visW * clampedFill) {
    cardW = visW * clampedFill;
    cardH = cardW / cardAspect;
  }

  const x0 = (vidW - cardW) / 2;
  const y0 = (vidH - cardH) / 2;
  return {
    x: clamp01(x0 / vidW),
    y: clamp01(y0 / vidH),
    width: clamp01(cardW / vidW),
    height: clamp01(cardH / vidH),
  };
}

/**
 * Expand/normalize a tapped StageBox on a (vidW × vidH) frame so its pixel aspect ratio
 * is always an exact 5:7 standard sporting card (preventing narrow vertical sliver crops).
 */
export function fitStageBoxToCardAspect(
  box: StageBox,
  vidW: number,
  vidH: number,
  cardAspect = STANDARD_CARD_ASPECT
): StageBox {
  if (vidW <= 0 || vidH <= 0) return box;
  let pw = Math.max(32, box.width * vidW);
  let ph = Math.max(32, box.height * vidH);
  const cx = (box.x + box.width / 2) * vidW;
  const cy = (box.y + box.height / 2) * vidH;

  if (pw / ph < cardAspect) {
    pw = ph * cardAspect;
  } else {
    ph = pw / cardAspect;
  }

  // Clamp if expanded box exceeds sensor dimensions while preserving 5:7 aspect
  if (pw > vidW * 0.96) {
    pw = vidW * 0.96;
    ph = pw / cardAspect;
  }
  if (ph > vidH * 0.96) {
    ph = vidH * 0.96;
    pw = ph * cardAspect;
  }

  const x0 = Math.max(0, Math.min(vidW - pw, cx - pw / 2));
  const y0 = Math.max(0, Math.min(vidH - ph, cy - ph / 2));

  return {
    x: x0 / vidW,
    y: y0 / vidH,
    width: pw / vidW,
    height: ph / vidH,
  };
}

/**
 * Mean absolute difference (0..255) between two equal-length grayscale buffers.
 * Used to detect when a card has been swapped (diff > motionThreshold) and then
 * settled still (diff < settleThreshold).
 */
export function framePixelDiff(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

export interface PairedCard<T> {
  index: number; // 1-based card number
  front: T;
  back: T | null;
}

/**
 * Pair a batch of Front captures [1..N] with Back captures [1..M].
 * When `reverseBacks` is true (stack flipped over in one move without re-dealing),
 * Back #1 pairs with Front #N, Back #2 with Front #(N-1), etc.
 */
export function pairFrontsAndBacks<T>(
  fronts: T[],
  backs: T[],
  reverseBacks = false
): PairedCard<T>[] {
  const orderedBacks = reverseBacks ? [...backs].reverse() : backs;
  return fronts.map((front, i) => ({
    index: i + 1,
    front,
    back: orderedBacks[i] ?? null,
  }));
}

export function loadStageBox(storage?: Storage | null): StageBox | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StageBox>;
    if (
      typeof p?.x === 'number' &&
      typeof p?.y === 'number' &&
      typeof p?.width === 'number' &&
      typeof p?.height === 'number' &&
      p.width > 0.04 &&
      p.height > 0.04
    ) {
      return { x: p.x, y: p.y, width: p.width, height: p.height };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveStageBox(storage: Storage | null | undefined, box: StageBox): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(box));
  } catch {
    // ignore
  }
}

export function clearStageBox(storage?: Storage | null): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
