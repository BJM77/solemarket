import { describe, it, expect } from 'vitest';
import {
  buildStageBoxFromTwoTaps,
  centeredCardStageBox,
  fitStageBoxToCardAspect,
  framePixelDiff,
  pairFrontsAndBacks,
  STANDARD_CARD_ASPECT,
} from './lock-stage';

describe('buildStageBoxFromTwoTaps', () => {
  it('computes a normalized box with bleed margin regardless of tap order', () => {
    const box = buildStageBoxFromTwoTaps({ x: 0.7, y: 0.8 }, { x: 0.3, y: 0.2 }, 0.05);
    expect(box.x).toBeCloseTo(0.28, 3);
    expect(box.y).toBeCloseTo(0.17, 3);
    expect(box.width).toBeCloseTo(0.44, 3);
    expect(box.height).toBeCloseTo(0.66, 3);
  });

  it('locks pixel dimensions to exact 5:7 card aspect across portrait and landscape sensors', () => {
    for (const [vidW, vidH] of [[1080, 1920], [1920, 1080], [3840, 2160]] as const) {
      const centered = centeredCardStageBox(vidW, vidH, 3 / 4, 0.78);
      expect((centered.width * vidW) / (centered.height * vidH)).toBeCloseTo(STANDARD_CARD_ASPECT, 3);

      const narrowTap = buildStageBoxFromTwoTaps({ x: 0.4, y: 0.15 }, { x: 0.6, y: 0.85 }, 0.03);
      const fitted = fitStageBoxToCardAspect(narrowTap, vidW, vidH);
      expect((fitted.width * vidW) / (fitted.height * vidH)).toBeCloseTo(STANDARD_CARD_ASPECT, 3);
    }
  });
});

describe('framePixelDiff', () => {
  it('returns 0 for identical frames and mean diff for changed frames', () => {
    const a = new Uint8Array([10, 20, 30, 40]);
    const b = new Uint8Array([10, 20, 30, 40]);
    const c = new Uint8Array([30, 40, 50, 60]);
    expect(framePixelDiff(a, b)).toBe(0);
    expect(framePixelDiff(a, c)).toBe(20);
  });
});

describe('pairFrontsAndBacks', () => {
  it('pairs 1->1, 2->2, 3->3 in normal order', () => {
    const pairs = pairFrontsAndBacks(['F1', 'F2', 'F3'], ['B1', 'B2', 'B3'], false);
    expect(pairs).toEqual([
      { index: 1, front: 'F1', back: 'B1' },
      { index: 2, front: 'F2', back: 'B2' },
      { index: 3, front: 'F3', back: 'B3' },
    ]);
  });

  it('pairs reversed stack (F1->B3, F2->B2, F3->B1) when reverseBacks is true', () => {
    const pairs = pairFrontsAndBacks(['F1', 'F2', 'F3'], ['B3', 'B2', 'B1'], true);
    expect(pairs).toEqual([
      { index: 1, front: 'F1', back: 'B1' },
      { index: 2, front: 'F2', back: 'B2' },
      { index: 3, front: 'F3', back: 'B3' },
    ]);
  });
});
