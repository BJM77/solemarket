import { describe, it, expect } from 'vitest';
import {
  isForegroundPixel,
  loadCalibratedMat,
  sampleEmptyMatFromRgba,
} from './mat-calibration';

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
  it('detects a dark neutral mat as lightOnDark and uniform', () => {
    const mat = sampleEmptyMatFromRgba(makeSolidRgba(100, 100, 24, 28, 36), 100, 100);
    expect(mat.version).toBe(2);
    expect(mat.background).toBe('black');
    expect(mat.maskMode).toBe('lightOnDark');
    expect(mat.isUniform).toBe(true);
    expect(mat.hex).toBe('#181c24');
    expect(mat.sampleCount).toBeGreaterThan(0);
  });

  it('detects a green cutting mat as colorDistance and separates card pixels', () => {
    const mat = sampleEmptyMatFromRgba(makeSolidRgba(100, 100, 34, 139, 90), 100, 100);
    expect(mat.maskMode).toBe('colorDistance');
    expect(mat.isUniform).toBe(true);
    // Same green mat pixel -> background (false)
    expect(isForegroundPixel(36, 141, 88, mat)).toBe(false);
    // White card border pixel -> foreground (true)
    expect(isForegroundPixel(240, 240, 240, mat)).toBe(true);
  });

  it('flags a non-uniform surface (e.g. card accidentally left on mat)', () => {
    const w = 100;
    const h = 100;
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        const isLeftHalf = x < 50;
        buf[off] = isLeftHalf ? 20 : 240;
        buf[off + 1] = isLeftHalf ? 20 : 240;
        buf[off + 2] = isLeftHalf ? 20 : 240;
        buf[off + 3] = 255;
      }
    }
    const mat = sampleEmptyMatFromRgba(buf, w, h);
    expect(mat.isUniform).toBe(false);
    expect(mat.spread).toBeGreaterThan(26);
  });

  it('migrates v1 localStorage entries cleanly to v2', () => {
    const store = new Map<string, string>();
    store.set(
      'benched:autocard-mat',
      JSON.stringify({ r: 34, g: 139, b: 90, luma: 102, hex: '#228b5a', background: 'black' })
    );
    const fakeStorage = { getItem: (k: string) => store.get(k) ?? null } as Storage;
    const migrated = loadCalibratedMat(fakeStorage);
    expect(migrated).not.toBeNull();
    expect(migrated!.version).toBe(2);
    expect(migrated!.maskMode).toBe('colorDistance');
  });
});
