/**
 * Empty-mat background calibration for AutoCard.
 * Captures a frame with no card on the surface, samples the center 50%
 * to determine the exact mat RGB & luminance, and selects the optimal
 * dark/light edge-detection mode automatically.
 */

export interface CalibratedMat {
  r: number;
  g: number;
  b: number;
  luma: number;
  hex: string;
  background: 'black' | 'white';
  calibratedAt: string;
}

const STORAGE_KEY = 'benched:autocard-mat';

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function sampleEmptyMatFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): CalibratedMat {
  const x0 = Math.floor(width * 0.25);
  const x1 = Math.max(x0 + 1, Math.floor(width * 0.75));
  const y0 = Math.floor(height * 0.25);
  const y1 = Math.max(y0 + 1, Math.floor(height * 0.75));
  const stepX = Math.max(1, Math.floor((x1 - x0) / 40));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 40));

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const off = (y * width + x) * 4;
      rSum += rgba[off];
      gSum += rgba[off + 1];
      bSum += rgba[off + 2];
      count++;
    }
  }

  const r = count ? Math.round(rSum / count) : 0;
  const g = count ? Math.round(gSum / count) : 0;
  const b = count ? Math.round(bSum / count) : 0;
  const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  const hex = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  const background: 'black' | 'white' = luma < 128 ? 'black' : 'white';

  return {
    r,
    g,
    b,
    luma,
    hex,
    background,
    calibratedAt: new Date().toISOString(),
  };
}

export function loadCalibratedMat(storage?: Storage | null): CalibratedMat | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CalibratedMat;
    if (typeof parsed?.hex === 'string' && (parsed.background === 'black' || parsed.background === 'white')) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveCalibratedMat(storage: Storage | null | undefined, mat: CalibratedMat): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(mat));
  } catch {
    // ignore
  }
}

export function clearCalibratedMat(storage?: Storage | null): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
