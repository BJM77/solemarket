/**
 * GradeCam BQI (Benched Quality Index) — photo quality metrics on rectified card buffers.
 *
 * IMPORTANT: Measures PHOTO QUALITY ONLY (sharpness, glare/lighting, native resolution,
 * and perspective skew). Never predicts or implies a card condition grade.
 */
import { laplacianVariance, toGray } from '@/lib/autocard/detect';
import { analyseLighting } from '@/lib/autocard/lighting';
import { dist, type Quad } from '@/lib/autocard/geometry';

export const QUALITY_DISCLAIMER =
  'BQI measures photo clarity, lighting, and capture angle only — never card condition or a grading score.';

export type BqiBand = 'excellent' | 'good' | 'fair' | 'retake';

export interface FrameMetrics {
  sharpness: number;
  glare: number;
  edgeGlare: number;
  meanLuma: number;
  /** Native source pixels across the card's 63mm width before rectification. */
  pxPerMm: number;
  tiltDeg: number;
}

export interface BqiBreakdown {
  composite: number; // 0..100
  sharpnessScore: number;
  lightingScore: number;
  resolutionScore: number;
  band: BqiBand;
  reasons: string[];
  disclaimer: string;
}

export function bandForComposite(score: number): BqiBand {
  if (score >= 85) return 'excellent';
  if (score >= 72) return 'good';
  if (score >= 58) return 'fair';
  return 'retake';
}

/**
 * Extract sharpness & lighting metrics from an already-rectified RGBA card buffer,
 * plus the native resolution (pxPerMm) measured on the original unwarped quad.
 */
export function extractRectifiedMetrics(
  rectifiedRgba: Uint8ClampedArray,
  width: number,
  height: number,
  sourceQuad: Quad
): FrameMetrics {
  const gray = toGray(rectifiedRgba, width, height);
  // Downsample to ~300px wide so Laplacian sharpness is scale-consistent across cameras
  const sw = 250;
  const sh = Math.max(100, Math.round((height / width) * sw));
  const small = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor((y * height) / sh));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor((x * width) / sw));
      small[y * sw + x] = gray[sy * width + sx];
    }
  }

  const marginX = Math.round(sw * 0.06);
  const marginY = Math.round(sh * 0.06);
  const sharpness = laplacianVariance(small, sw, sh, {
    x0: marginX,
    y0: marginY,
    x1: sw - marginX,
    y1: sh - marginY,
  });

  const fullQuad: Quad = [
    { x: 2, y: 2 },
    { x: sw - 3, y: 2 },
    { x: sw - 3, y: sh - 3 },
    { x: 2, y: sh - 3 },
  ];
  const light = analyseLighting(small, sw, sh, fullQuad);

  const srcCardWidthPx = (dist(sourceQuad[0], sourceQuad[1]) + dist(sourceQuad[3], sourceQuad[2])) / 2;
  const pxPerMm = srcCardWidthPx / 63;

  return {
    sharpness,
    glare: light.glare,
    edgeGlare: light.edgeGlare,
    meanLuma: light.meanLuma,
    pxPerMm,
    tiltDeg: 0,
  };
}

export function computeBqi(metrics: FrameMetrics): BqiBreakdown {
  const reasons: string[] = [];

  // 1. Sharpness (0..100): >= 140 variance at 250px width is crisp
  const sharpnessScore = Math.max(0, Math.min(100, Math.round((metrics.sharpness / 150) * 100)));
  if (sharpnessScore < 55) {
    reasons.push('Photo looks slightly soft — hold steady or tap to focus.');
  }

  // 2. Lighting & glare (0..100)
  let lightingScore = 100;
  if (metrics.glare > 0.025) {
    lightingScore -= Math.min(55, Math.round((metrics.glare - 0.025) * 900));
    reasons.push('Glare spot detected on card surface — tilt slightly away from overhead light.');
  }
  if (metrics.meanLuma < 55) {
    lightingScore -= Math.round((55 - metrics.meanLuma) * 0.9);
    reasons.push('Scene is dim — add indirect light for clearer corners.');
  } else if (metrics.meanLuma > 235) {
    lightingScore -= Math.round((metrics.meanLuma - 235) * 1.4);
    reasons.push('Card looks overexposed.');
  }
  lightingScore = Math.max(0, Math.min(100, lightingScore));

  // 3. Resolution (0..100): 8+ px/mm (~500px card width) is good, 12+ px/mm (~750px+) is excellent
  const resolutionScore = Math.max(0, Math.min(100, Math.round(((metrics.pxPerMm - 2.5) / 9.5) * 100)));
  if (metrics.pxPerMm < 6) {
    reasons.push('Card is small in frame — move camera closer for higher detail.');
  }

  const composite = Math.max(
    0,
    Math.min(
      100,
      Math.round(sharpnessScore * 0.45 + lightingScore * 0.3 + resolutionScore * 0.25)
    )
  );

  return {
    composite,
    sharpnessScore,
    lightingScore,
    resolutionScore,
    band: bandForComposite(composite),
    reasons,
    disclaimer: QUALITY_DISCLAIMER,
  };
}
