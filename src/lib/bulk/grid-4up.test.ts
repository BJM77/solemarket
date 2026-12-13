import { describe, it, expect } from 'vitest';
import { getFourUpCropRects, mirrorFourUpSlots } from './grid-4up';

describe('getFourUpCropRects', () => {
  it('returns 4 non-overlapping 5:7 rects inside a 4000x3000 photo', () => {
    const rects = getFourUpCropRects(4000, 3000);
    expect(rects).toHaveLength(4);

    for (const r of rects) {
      expect(r.width).toBeGreaterThan(500);
      expect(r.height).toBeGreaterThan(700);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(4000);
      expect(r.y + r.height).toBeLessThanOrEqual(3000);
      // 5:7 ratio (~0.714)
      expect(r.width / r.height).toBeCloseTo(5 / 7, 1);
    }

    // Top-left does not overlap Top-right
    expect(rects[0].x + rects[0].width).toBeLessThan(rects[1].x);
    // Top-left does not overlap Bottom-left
    expect(rects[0].y + rects[0].height).toBeLessThan(rects[2].y);
  });
});

describe('mirrorFourUpSlots', () => {
  it('swaps left and right columns for page-flipped back sheets', () => {
    expect(mirrorFourUpSlots(['A', 'B', 'C', 'D'])).toEqual(['B', 'A', 'D', 'C']);
  });
});
