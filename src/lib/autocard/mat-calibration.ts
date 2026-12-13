/**
 * Empty-mat background calibration for AutoCard (schema v2).
 * Captures a frame with no card on the surface, computes median RGB + perceptual
 * spread across the center 50%, rejects non-uniform surfaces, and provides a
 * 3-channel perceptual color-distance foreground test for any solid mat color
 * (black, white, green cutting mat, blue playmat, wood, etc.).
 */

export type MatMaskMode = 'lightOnDark' | 'darkOnLight' | 'colorDistance';

export interface CalibratedMat {
  version: 2;
  r: number;
  g: number;
  b: number;
  luma: number;
  hex: string;
  /** Mean absolute perceptual RGB distance from median (lower = more uniform). */
  spread: number;
  /** True when the sampled surface is uniform enough for reliable edge detection. */
  isUniform: boolean;
  /** Recommended foreground color-distance threshold derived from surface spread. */
  threshold: number;
  /** Number of pixels sampled. */
  sampleCount: number;
  /** Contrast / mask strategy for downstream detectors. */
  maskMode: MatMaskMode;
  /** Fallback binary background mode for legacy luma-only paths. */
  background: 'black' | 'white';
  calibratedAt: string;
}

const STORAGE_KEY = 'benched:autocard-mat';
const MAX_UNIFORM_SPREAD = 26;

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

/** Perceptual weighted RGB distance (0..255 scale). */
export function perceptualRgbDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db);
}

/**
 * 3-channel foreground test against a calibrated mat.
 * Works on any solid mat color (including green cutting mats and blue playmats).
 */
export function isForegroundPixel(
  r: number,
  g: number,
  b: number,
  mat: Pick<CalibratedMat, 'r' | 'g' | 'b' | 'threshold'>
): boolean {
  return perceptualRgbDistance(r, g, b, mat.r, mat.g, mat.b) > mat.threshold;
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

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const off = (y * width + x) * 4;
      rs.push(rgba[off]);
      gs.push(rgba[off + 1]);
      bs.push(rgba[off + 2]);
    }
  }

  const sampleCount = rs.length;
  const r = median(rs);
  const g = median(gs);
  const b = median(bs);

  let distSum = 0;
  for (let i = 0; i < sampleCount; i++) {
    distSum += perceptualRgbDistance(rs[i], gs[i], bs[i], r, g, b);
  }
  const spread = sampleCount > 0 ? Math.round((distSum / sampleCount) * 10) / 10 : 0;
  const isUniform = sampleCount > 0 && spread <= MAX_UNIFORM_SPREAD;
  const threshold = Math.max(28, Math.min(85, Math.round(spread * 3 + 22)));

  const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  const hex = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  const background: 'black' | 'white' = luma < 128 ? 'black' : 'white';

  let maskMode: MatMaskMode;
  if (chroma >= 30) {
    maskMode = 'colorDistance';
  } else {
    maskMode = luma < 128 ? 'lightOnDark' : 'darkOnLight';
  }

  return {
    version: 2,
    r,
    g,
    b,
    luma,
    hex,
    spread,
    isUniform,
    threshold,
    sampleCount,
    maskMode,
    background,
    calibratedAt: new Date().toISOString(),
  };
}

export function loadCalibratedMat(storage?: Storage | null): CalibratedMat | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CalibratedMat>;
    if (
      typeof parsed?.r !== 'number' ||
      typeof parsed?.g !== 'number' ||
      typeof parsed?.b !== 'number' ||
      typeof parsed?.hex !== 'string'
    ) {
      return null;
    }

    // Migrate v1 entries cleanly to v2
    const luma = typeof parsed.luma === 'number' ? parsed.luma : Math.round(0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b);
    const chroma = Math.max(parsed.r, parsed.g, parsed.b) - Math.min(parsed.r, parsed.g, parsed.b);
    const background: 'black' | 'white' = parsed.background === 'white' || luma >= 128 ? 'white' : 'black';
    const maskMode: MatMaskMode =
      parsed.maskMode === 'lightOnDark' || parsed.maskMode === 'darkOnLight' || parsed.maskMode === 'colorDistance'
        ? parsed.maskMode
        : chroma >= 30
        ? 'colorDistance'
        : luma < 128
        ? 'lightOnDark'
        : 'darkOnLight';

    return {
      version: 2,
      r: parsed.r,
      g: parsed.g,
      b: parsed.b,
      luma,
      hex: parsed.hex,
      spread: typeof parsed.spread === 'number' ? parsed.spread : 0,
      isUniform: typeof parsed.isUniform === 'boolean' ? parsed.isUniform : true,
      threshold: typeof parsed.threshold === 'number' ? parsed.threshold : 32,
      sampleCount: typeof parsed.sampleCount === 'number' ? parsed.sampleCount : 0,
      maskMode,
      background,
      calibratedAt: typeof parsed.calibratedAt === 'string' ? parsed.calibratedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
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
