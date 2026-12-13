import { describe, it, expect } from 'vitest';
import { sampleEmptyMatFromRgba } from './mat-calibration';

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

describe('sampleEmptyMatFromRgba', () => {
  it('detects a dark mat and outputs accurate hex', () => {
    const mat = sampleEmptyMatFromRgba(makeSolidRgba(100, 100, 24, 28, 36), 100, 100);
    expect(mat.background).toBe('black');
    expect(mat.hex).toBe('#181c24');
    expect(mat.luma).toBeLessThan(128);
  });

  it('detects a light mat and outputs accurate hex', () => {
    const mat = sampleEmptyMatFromRgba(makeSolidRgba(100, 100, 235, 235, 230), 100, 100);
    expect(mat.background).toBe('white');
    expect(mat.hex).toBe('#ebebe6');
    expect(mat.luma).toBeGreaterThanOrEqual(128);
  });
});
