import { describe, it, expect } from 'vitest';
import {
  computeCenteringMetrics,
  detectCardCentering,
  type CenteringFrame,
} from './centering';

function makeCardBuffer(
  width: number,
  height: number,
  borders: { left: number; right: number; top: number; bottom: number },
  borderColor: [number, number, number] = [240, 240, 240],
  innerColor: [number, number, number] = [30, 60, 120]
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inBorder =
        x < borders.left ||
        x >= width - borders.right ||
        y < borders.top ||
        y >= height - borders.bottom;
      const [r, g, b] = inBorder ? borderColor : innerColor;
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe('computeCenteringMetrics', () => {
  it('computes 50/50 and Within Range 10 for perfectly centered frame', () => {
    const frame: CenteringFrame = { left: 0.06, right: 0.94, top: 0.05, bottom: 0.95 };
    const m = computeCenteringMetrics(frame);
    expect(m.leftPct).toBe(50);
    expect(m.rightPct).toBe(50);
    expect(m.topPct).toBe(50);
    expect(m.bottomPct).toBe(50);
    expect(m.centeringRange).toBe('Within Range 10 (55/45 or better)');
  });

  it('computes off-center ratios and updates centering range accurately', () => {
    // Left border = 0.06, right border = 0.04 => 60 / 40 => Range 9
    const frame: CenteringFrame = { left: 0.06, right: 0.96, top: 0.05, bottom: 0.95 };
    const m = computeCenteringMetrics(frame);
    expect(m.leftPct).toBe(60);
    expect(m.rightPct).toBe(40);
    expect(m.centeringRange).toBe('Within Range 9 (60/40 or better)');
  });
});

describe('detectCardCentering', () => {
  it('detects a clean symmetric bordered card accurately', () => {
    const w = 250;
    const h = 350;
    const buf = makeCardBuffer(w, h, { left: 15, right: 15, top: 18, bottom: 18 });
    const res = detectCardCentering(buf, w, h);

    expect(res.status).toBe('measured');
    expect(res.metrics).not.toBeNull();
    expect(res.metrics!.leftPct).toBeGreaterThanOrEqual(48);
    expect(res.metrics!.leftPct).toBeLessThanOrEqual(52);
    expect(res.metrics!.centeringRange).toBe('Within Range 10 (55/45 or better)');
  });

  it('detects an off-center bordered card accurately', () => {
    const w = 250;
    const h = 350;
    // Left = 24px, Right = 12px => 66.7 / 33.3 => PSA 7
    const buf = makeCardBuffer(w, h, { left: 24, right: 12, top: 18, bottom: 18 });
    const res = detectCardCentering(buf, w, h);

    expect(res.status).toBe('measured');
    expect(res.metrics).not.toBeNull();
    expect(res.metrics!.leftPct).toBeGreaterThan(62);
    expect(res.metrics!.centeringRange).toBe('Within Range 7 (70/30 or better)');
  });

  it('returns unmeasurable on a full-art / borderless card instead of guessing', () => {
    const w = 250;
    const h = 350;
    // Smooth gradient across the whole card with no border step
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = Math.round((x / w) * 180);
        data[idx + 1] = Math.round((y / h) * 180);
        data[idx + 2] = 100;
        data[idx + 3] = 255;
      }
    }
    const res = detectCardCentering(data, w, h);
    expect(res.status).toBe('unmeasurable');
    expect(res.metrics).toBeNull();
    expect(res.reason).toContain('No reliable inner border');
  });
});
