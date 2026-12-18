import { describe, expect, it } from 'vitest';
import type { Quad } from '@/lib/autocard/geometry';
import { detectCardsInRgba } from './multi/detect-multi';
import { pairFrontsAndBacks } from './multi/quad-matching';
import { computePerspectiveSkew, scoreRectifiedBuffer } from './multi/perspective-metrics';
import { QUALITY_DISCLAIMER } from './quality-score';

/** Rasterize a rotated filled rectangle onto an RGBA buffer for deterministic CV testing. */
function drawRotatedCard(
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  cx: number,
  cy: number,
  cardW: number,
  cardH: number,
  angleDeg: number,
  rgb: [number, number, number] = [235, 235, 240]
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = cardW / 2;
  const hh = cardH / 2;
  const rBound = Math.ceil(Math.hypot(hw, hh)) + 2;

  for (let y = Math.max(0, Math.floor(cy - rBound)); y <= Math.min(imgH - 1, Math.ceil(cy + rBound)); y++) {
    for (let x = Math.max(0, Math.floor(cx - rBound)); x <= Math.min(imgW - 1, Math.ceil(cx + rBound)); x++) {
      const dx = x - cx;
      const dy = y - cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
        const i = (y * imgW + x) * 4;
        rgba[i] = rgb[0];
        rgba[i + 1] = rgb[1];
        rgba[i + 2] = rgb[2];
        rgba[i + 3] = 255;
      }
    }
  }
}

describe('GradeCam v2 — detectCardsInRgba (angled multi-card detector)', () => {
  it('detects multiple cards at different angles (0°, +18°, -14°) and sorts in reading order', () => {
    const W = 900;
    const H = 600;
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      rgba[i * 4] = 18;
      rgba[i * 4 + 1] = 20;
      rgba[i * 4 + 2] = 24;
      rgba[i * 4 + 3] = 255;
    }

    // 3 standard 5:7 cards (150 x 210 px) placed left-to-right with distinct rotations
    drawRotatedCard(rgba, W, H, 180, 290, 150, 210, 18);
    drawRotatedCard(rgba, W, H, 450, 300, 150, 210, 0);
    drawRotatedCard(rgba, W, H, 720, 295, 150, 210, -14);

    const detected = detectCardsInRgba(rgba, W, H, { bg: 'black' });
    expect(detected).toHaveLength(3);
    expect(detected.map((d) => d.order)).toEqual([0, 1, 2]);

    // Reading order left-to-right: card 0 near x=180, card 1 near x=450, card 2 near x=720
    const centersX = detected.map(
      (d) => (d.quad[0].x + d.quad[1].x + d.quad[2].x + d.quad[3].x) / 4
    );
    expect(centersX[0]).toBeLessThan(centersX[1]);
    expect(centersX[1]).toBeLessThan(centersX[2]);

    // Angles reflect positive tilt on card 0, ~0 on card 1, negative tilt on card 2
    expect(detected[0].angleDeg).toBeGreaterThan(10);
    expect(Math.abs(detected[1].angleDeg)).toBeLessThanOrEqual(4);
    expect(detected[2].angleDeg).toBeLessThan(-8);

    // Every detected card has standard ~5:7 (0.714) aspect ratio
    for (const c of detected) {
      expect(c.aspect).toBeGreaterThan(0.62);
      expect(c.aspect).toBeLessThan(0.82);
    }
  });
});

function boxQuad(x: number, y: number, w: number, h: number): Quad {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

describe('GradeCam v2 — pairFrontsAndBacks (Hungarian spatial flip matcher)', () => {
  it('pairs 4 cards flipped in place even when detection order differs', () => {
    const fronts: Quad[] = [
      boxQuad(100, 100, 200, 280),
      boxQuad(500, 110, 200, 280),
      boxQuad(110, 520, 200, 280),
      boxQuad(510, 530, 200, 280),
    ];
    // Suppose backs were detected in scrambled order [2, 0, 3, 1] with slight flip jitter
    const backs: Quad[] = [
      boxQuad(118, 512, 198, 278), // matches front 2
      boxQuad(95, 108, 204, 282),  // matches front 0
      boxQuad(504, 535, 196, 276), // matches front 3
      boxQuad(508, 104, 202, 280), // matches front 1
    ];

    const res = pairFrontsAndBacks(fronts, backs, 1000, 1000);
    expect(res.frontToBack).toEqual([1, 3, 0, 2]);
    expect(res.backToFront).toEqual([2, 0, 3, 1]);
    expect(res.unmatchedFronts).toEqual([]);
    expect(res.unmatchedBacks).toEqual([]);
    expect(res.confidence.every((c) => c > 0.8)).toBe(true);
  });

  it('fails safely to unmatched instead of mis-pairing when a card was moved across the table', () => {
    const fronts: Quad[] = [boxQuad(100, 100, 200, 280)];
    const movedBack: Quad[] = [boxQuad(700, 650, 200, 280)];

    const res = pairFrontsAndBacks(fronts, movedBack, 1000, 1000);
    expect(res.frontToBack).toEqual([-1]);
    expect(res.backToFront).toEqual([-1]);
    expect(res.unmatchedFronts).toEqual([0]);
    expect(res.unmatchedBacks).toEqual([0]);
  });

  it('pairs accurately under handheld camera pan (+220px) and zoom (1.15x) and flags cameraShifted', () => {
    const fronts: Quad[] = [
      boxQuad(80, 100, 160, 224),
      boxQuad(320, 110, 160, 224),
      boxQuad(90, 420, 160, 224),
      boxQuad(330, 430, 160, 224),
    ];
    // Simulate seller picking phone back up shifted +220px right, +60px down, and 1.12x closer
    const shiftX = 220;
    const shiftY = 60;
    const zoom = 1.12;
    const backs: Quad[] = fronts.map((q) =>
      q.map((p) => ({ x: p.x * zoom + shiftX, y: p.y * zoom + shiftY })) as Quad
    );

    const res = pairFrontsAndBacks(fronts, backs, 1000, 1000);
    expect(res.usedRelativeNormalization).toBe(true);
    expect(res.cameraShifted).toBe(true);
    expect(res.centroidShiftFraction).toBeGreaterThan(0.15);
    expect(res.frontToBack).toEqual([0, 1, 2, 3]);
    expect(res.unmatchedFronts).toEqual([]);
    expect(res.unmatchedBacks).toEqual([]);
  });

  it('falls back to absolute matching when counts differ so a missing back never skews the rest', () => {
    const fronts: Quad[] = [
      boxQuad(100, 100, 180, 252),
      boxQuad(500, 100, 180, 252),
      boxQuad(100, 500, 180, 252),
    ];
    // Seller forgot card #2's back
    const backs: Quad[] = [
      boxQuad(105, 104, 180, 252),
      boxQuad(98, 504, 180, 252),
    ];

    const res = pairFrontsAndBacks(fronts, backs, 1000, 1000);
    expect(res.usedRelativeNormalization).toBe(false);
    expect(res.frontToBack).toEqual([0, -1, 1]);
    expect(res.unmatchedFronts).toEqual([1]);
    expect(res.unmatchedBacks).toEqual([]);
  });
});

describe('GradeCam v2 — perspectiveSkew & BQI scoring', () => {
  it('does not penalize planar desk rotation, but caps BQI at 75 for steep oblique skew', () => {
    const W = 250;
    const H = 350;
    const crispRgba = new Uint8ClampedArray(W * H * 4);
    // High-contrast checkerboard texture (sharp, mid-luma, zero glare)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = ((x >> 2) + (y >> 2)) % 2 === 0 ? 175 : 95;
        const i = (y * W + x) * 4;
        crispRgba[i] = v;
        crispRgba[i + 1] = v;
        crispRgba[i + 2] = v;
        crispRgba[i + 3] = 255;
      }
    }

    // Planar rotated 800x1120 quad (opposite sides equal -> skew ≈ 0)
    const flatRotatedQuad: Quad = [
      { x: 200, y: 100 },
      { x: 960, y: 260 },
      { x: 736, y: 1325 },
      { x: -24, y: 1165 },
    ];
    expect(computePerspectiveSkew(flatRotatedQuad)).toBeLessThan(0.05);
    const flatScore = scoreRectifiedBuffer(crispRgba, W, H, flatRotatedQuad, 0);
    expect(flatScore.bqi.composite).toBeGreaterThan(80);
    expect(flatScore.bqi.disclaimer).toBe(QUALITY_DISCLAIMER);

    // Steep trapezoid (far top edge half the width of near bottom edge -> skew = 1.0)
    const steepTrapezoid: Quad = [
      { x: 350, y: 100 },
      { x: 750, y: 100 }, // top width = 400
      { x: 950, y: 1100 },
      { x: 150, y: 1100 }, // bottom width = 800 -> ratio = 2.0 -> skew = 1.0
    ];
    expect(computePerspectiveSkew(steepTrapezoid)).toBeGreaterThan(0.6);
    const steepScore = scoreRectifiedBuffer(crispRgba, W, H, steepTrapezoid, 1);
    expect(steepScore.bqi.composite).toBeLessThanOrEqual(75);
    expect(steepScore.bqi.reasons[0]).toMatch(/steep oblique angle/i);
  });
});
