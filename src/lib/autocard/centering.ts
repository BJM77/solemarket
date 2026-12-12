/**
 * Pure TypeScript / Canvas card centering measurement engine.
 * Zero external dependencies (no OpenCV.js / WASM).
 *
 * Detects the inner border frame on a rectified trading card image,
 * computes deterministic L/R and T/B pixel ratios, and explicitly reports
 * `unmeasurable` when no reliable inner border exists (e.g., full-art or borderless cards).
 */

export interface CenteringFrame {
  /** Normalized 0..1 distance from left edge to left inner border */
  left: number;
  /** Normalized 0..1 distance from left edge to right inner border */
  right: number;
  /** Normalized 0..1 distance from top edge to top inner border */
  top: number;
  /** Normalized 0..1 distance from top edge to bottom inner border */
  bottom: number;
}

export interface CenteringMetrics {
  leftPct: number;
  rightPct: number;
  topPct: number;
  bottomPct: number;
  lrLabel: string;
  tbLabel: string;
  worstRatio: number;
  /** Neutral front-centering range band (centering only — no grading company claims). */
  centeringRange: string;
}

export interface CenteringResult {
  status: 'measured' | 'unmeasurable';
  confidence: number;
  frame: CenteringFrame;
  metrics: CenteringMetrics | null;
  reason?: string;
}

export interface SavedCenteringMeasurement {
  frame: CenteringFrame;
  metrics: CenteringMetrics;
  manualOverride: boolean;
  measuredAt: string;
}

export const DEFAULT_CENTERING_FRAME: CenteringFrame = {
  left: 0.06,
  right: 0.94,
  top: 0.05,
  bottom: 0.95,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Compute deterministic L/R and T/B centering ratios and grade estimates
 * from a normalized 0..1 inner-border frame.
 */
export function computeCenteringMetrics(frame: CenteringFrame): CenteringMetrics {
  const leftBorder = Math.max(0.0001, clamp(frame.left, 0, 0.49));
  const rightBorder = Math.max(0.0001, clamp(1 - frame.right, 0, 0.49));
  const topBorder = Math.max(0.0001, clamp(frame.top, 0, 0.49));
  const bottomBorder = Math.max(0.0001, clamp(1 - frame.bottom, 0, 0.49));

  const lrTotal = leftBorder + rightBorder;
  const tbTotal = topBorder + bottomBorder;

  const leftPct = round1((leftBorder / lrTotal) * 100);
  const rightPct = round1(100 - leftPct);
  const topPct = round1((topBorder / tbTotal) * 100);
  const bottomPct = round1(100 - topPct);

  const worstRatio = Math.max(leftPct, rightPct, topPct, bottomPct);

  let centeringRange = 'Within Range 5 or lower (>75/25)';
  if (worstRatio <= 55) centeringRange = 'Within Range 10 (55/45 or better)';
  else if (worstRatio <= 60) centeringRange = 'Within Range 9 (60/40 or better)';
  else if (worstRatio <= 65) centeringRange = 'Within Range 8 (65/35 or better)';
  else if (worstRatio <= 70) centeringRange = 'Within Range 7 (70/30 or better)';
  else if (worstRatio <= 75) centeringRange = 'Within Range 6 (75/25 or better)';

  return {
    leftPct,
    rightPct,
    topPct,
    bottomPct,
    lrLabel: `${Math.round(leftPct)} / ${Math.round(rightPct)}`,
    tbLabel: `${Math.round(topPct)} / ${Math.round(bottomPct)}`,
    worstRatio,
    centeringRange,
  };
}

interface SideDetection {
  position: number; // normalized 0..1 from the scanned edge inward
  strength: number; // gradient magnitude 0..255
  confident: boolean;
}

/**
 * Scan inward from one edge along the middle 50% band to find the strongest
 * consistent color transition (border -> inner artwork).
 */
function detectEdgeBorder(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  side: 'left' | 'right' | 'top' | 'bottom'
): SideDetection {
  const isHorizontal = side === 'left' || side === 'right';
  const primaryLen = isHorizontal ? width : height;
  const secondaryLen = isHorizontal ? height : width;

  // Scan between 2% and 22% inward from the outer edge
  const minIdx = Math.max(2, Math.floor(primaryLen * 0.02));
  const maxIdx = Math.min(Math.floor(primaryLen * 0.22), Math.floor(primaryLen * 0.4));

  // Sample across the middle 50% of the perpendicular axis to avoid corners/badges
  const bandStart = Math.floor(secondaryLen * 0.25);
  const bandEnd = Math.floor(secondaryLen * 0.75);
  const bandStep = Math.max(1, Math.floor((bandEnd - bandStart) / 60));

  const profileR: number[] = [];
  const profileG: number[] = [];
  const profileB: number[] = [];

  for (let d = 0; d <= maxIdx + 2; d++) {
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;

    const p =
      side === 'left'
        ? d
        : side === 'right'
        ? width - 1 - d
        : side === 'top'
        ? d
        : height - 1 - d;

    for (let s = bandStart; s < bandEnd; s += bandStep) {
      const x = isHorizontal ? p : s;
      const y = isHorizontal ? s : p;
      const off = (y * width + x) * 4;
      rSum += rgba[off];
      gSum += rgba[off + 1];
      bSum += rgba[off + 2];
      count++;
    }

    profileR.push(count ? rSum / count : 0);
    profileG.push(count ? gSum / count : 0);
    profileB.push(count ? bSum / count : 0);
  }

  // Find the strongest color step between d-1 and d+1
  let bestD = minIdx;
  let bestStrength = 0;

  for (let d = minIdx; d <= maxIdx; d++) {
    const dr = profileR[d + 1] - profileR[d - 1];
    const dg = profileG[d + 1] - profileG[d - 1];
    const db = profileB[d + 1] - profileB[d - 1];
    const dist = Math.sqrt(dr * dr + dg * dg + db * db) / Math.sqrt(3);

    if (dist > bestStrength) {
      bestStrength = dist;
      bestD = d;
    }
  }

  // Check border uniformity before the detected transition
  let varianceSum = 0;
  let varianceCount = 0;
  if (bestD > minIdx + 1) {
    const refR = profileR[minIdx];
    const refG = profileG[minIdx];
    const refB = profileB[minIdx];
    for (let d = minIdx; d < bestD - 1; d++) {
      const dr = profileR[d] - refR;
      const dg = profileG[d] - refG;
      const db = profileB[d] - refB;
      varianceSum += Math.sqrt(dr * dr + dg * dg + db * db) / Math.sqrt(3);
      varianceCount++;
    }
  }
  const avgBorderNoise = varianceCount > 0 ? varianceSum / varianceCount : 0;

  // Confident if there is a clear step (>= 24) and the border itself is cleaner than the step
  const confident = bestStrength >= 24 && avgBorderNoise < bestStrength * 0.55;

  return {
    position: bestD / primaryLen,
    strength: bestStrength,
    confident,
  };
}

/**
 * Detect card centering from an RGBA pixel buffer (e.g. Canvas ImageData.data).
 * Returns `status: 'unmeasurable'` when no reliable inner border is found.
 */
export function detectCardCentering(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): CenteringResult {
  if (width < 40 || height < 40 || rgba.length < width * height * 4) {
    return {
      status: 'unmeasurable',
      confidence: 0,
      frame: { ...DEFAULT_CENTERING_FRAME },
      metrics: null,
      reason: 'Image resolution is too low to measure centering.',
    };
  }

  const left = detectEdgeBorder(rgba, width, height, 'left');
  const right = detectEdgeBorder(rgba, width, height, 'right');
  const top = detectEdgeBorder(rgba, width, height, 'top');
  const bottom = detectEdgeBorder(rgba, width, height, 'bottom');

  const confidentCount = [left, right, top, bottom].filter((s) => s.confident).length;
  const avgStrength = (left.strength + right.strength + top.strength + bottom.strength) / 4;
  const confidence = clamp((confidentCount / 4) * Math.min(1, avgStrength / 60), 0, 1);

  if (confidentCount < 4) {
    return {
      status: 'unmeasurable',
      confidence: round1(confidence),
      frame: {
        left: left.confident ? left.position : DEFAULT_CENTERING_FRAME.left,
        right: right.confident ? 1 - right.position : DEFAULT_CENTERING_FRAME.right,
        top: top.confident ? top.position : DEFAULT_CENTERING_FRAME.top,
        bottom: bottom.confident ? 1 - bottom.position : DEFAULT_CENTERING_FRAME.bottom,
      },
      metrics: null,
      reason:
        'No reliable inner border detected (common on full-art or borderless cards). Drag the lines manually or skip.',
    };
  }

  const frame: CenteringFrame = {
    left: clamp(left.position, 0.01, 0.4),
    right: clamp(1 - right.position, 0.6, 0.99),
    top: clamp(top.position, 0.01, 0.4),
    bottom: clamp(1 - bottom.position, 0.6, 0.99),
  };

  return {
    status: 'measured',
    confidence: round1(confidence),
    frame,
    metrics: computeCenteringMetrics(frame),
  };
}

/**
 * Route Firebase Storage URLs through our same-origin image proxy so Canvas
 * getImageData() never fails with CORS tainting in My Collection.
 */
export function toCanvasSafeUrl(imageUrl: string): string {
  if (!imageUrl || imageUrl.startsWith('blob:') || imageUrl.startsWith('data:') || imageUrl.startsWith('/')) {
    return imageUrl;
  }
  if (/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\//i.test(imageUrl)) {
    return `/api/listings/image-proxy?url=${encodeURIComponent(imageUrl)}`;
  }
  return imageUrl;
}

/**
 * Browser helper: load an image URL or Blob into an offscreen Canvas and run centering detection.
 */
export async function detectCardCenteringFromUrl(imageUrl: string): Promise<CenteringResult> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load card image for centering analysis.'));
    img.src = toCanvasSafeUrl(imageUrl);
  });

  // Scale down to max 600px on the longest edge for fast, low-memory analysis on mobile
  const maxDim = 600;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      status: 'unmeasurable',
      confidence: 0,
      frame: { ...DEFAULT_CENTERING_FRAME },
      metrics: null,
      reason: 'Canvas 2D context unavailable.',
    };
  }

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  return detectCardCentering(data, w, h);
}
