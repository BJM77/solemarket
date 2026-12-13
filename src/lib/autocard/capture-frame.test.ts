import { describe, it, expect } from 'vitest';
import type { Quad } from './geometry';
import { bleedFitsFrame, bleedScale, CAPTURE_ASPECT, CAPTURE_H_MM, CAPTURE_W_MM, CARD_BLEED_MM, CARD_H_MM, CARD_W_MM, clampRect, expandQuad, expandRect, quadOrientation } from './capture-frame';
import { homography, applyH } from './geometry';

const rectQuad = (x0: number, y0: number, x1: number, y1: number): Quad => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

describe('89 x 65 mm card -> 93 x 69 mm capture', () => {
  it('constants: +2 mm on every edge', () => {
    expect([CARD_W_MM, CARD_H_MM, CARD_BLEED_MM]).toEqual([65, 89, 2]);
    expect([CAPTURE_W_MM, CAPTURE_H_MM]).toEqual([69, 93]);
    expect(CAPTURE_ASPECT).toBeCloseTo(69 / 93, 10);
  });
  it('bleed scale is 69/65 across and 93/89 down (swapped in landscape)', () => {
    expect(bleedScale('portrait')).toEqual({ sx: 69 / 65, sy: 93 / 89 });
    expect(bleedScale('landscape')).toEqual({ sx: 93 / 89, sy: 69 / 65 });
  });
  it('expands a portrait rect about its centre', () => {
    const r = expandRect({ x0: 100, y0: 100, x1: 100 + 650, y1: 100 + 890 }, 2000, 2000);
    expect(r.x1 - r.x0).toBeCloseTo(690, 6);
    expect(r.y1 - r.y0).toBeCloseTo(930, 6);
    expect(r.x0).toBeCloseTo(80, 6); expect(r.y0).toBeCloseTo(80, 6); // 2 mm = 20 px at 10 px/mm
  });
  it('expands a landscape rect (card lying sideways)', () => {
    const r = expandRect({ x0: 100, y0: 100, x1: 100 + 890, y1: 100 + 650 }, 2000, 2000);
    expect(r.x1 - r.x0).toBeCloseTo(930, 6);
    expect(r.y1 - r.y0).toBeCloseTo(690, 6);
  });
  it('clamps to the frame (never out of bounds)', () => {
    const r = expandRect({ x0: 5, y0: 5, x1: 655, y1: 895 }, 660, 900);
    expect(r).toEqual({ x0: 0, y0: 0, x1: 660, y1: 900 });
    expect(clampRect({ x0: 50, y0: -3, x1: -10, y1: 40 }, 30, 30)).toEqual({ x0: 0, y0: 0, x1: 30, y1: 30 });
  });
  it('expands an axis-aligned quad by exactly 2 mm per edge', () => {
    const q = expandQuad(rectQuad(100, 100, 750, 990));
    expect(q[0].x).toBeCloseTo(80, 6); expect(q[0].y).toBeCloseTo(80, 6);
    expect(q[2].x).toBeCloseTo(770, 6); expect(q[2].y).toBeCloseTo(1010, 6);
    expect(quadOrientation(rectQuad(0, 0, 890, 650))).toBe('landscape');
    const l = expandQuad(rectQuad(100, 100, 990, 750));
    expect(l[2].x - l[0].x).toBeCloseTo(930, 6); expect(l[2].y - l[0].y).toBeCloseTo(690, 6);
  });
  it('follows the card perspective on a tilted (keystoned) quad', () => {
    const card = rectQuad(0, 0, 65, 89);
    const persp: Quad = [{ x: 210, y: 150 }, { x: 590, y: 160 }, { x: 640, y: 700 }, { x: 170, y: 690 }];
    const H = homography(card, persp);
    const want = [{ x: -2, y: -2 }, { x: 67, y: -2 }, { x: 67, y: 91 }, { x: -2, y: 91 }].map((p) => applyH(H, p));
    const got = expandQuad(persp);
    got.forEach((p, i) => { expect(p.x).toBeCloseTo(want[i].x, 6); expect(p.y).toBeCloseTo(want[i].y, 6); });
    // every expanded corner is outside the card corner
    expect(got[0].x).toBeLessThan(persp[0].x); expect(got[0].y).toBeLessThan(persp[0].y);
    expect(got[2].x).toBeGreaterThan(persp[2].x); expect(got[2].y).toBeGreaterThan(persp[2].y);
  });
  it('clamps quad corners to the frame and reports whether the bleed fits', () => {
    const q = rectQuad(2, 2, 652, 892);
    expect(bleedFitsFrame(q, 700, 950)).toBe(false);
    const c = expandQuad(q, { frameW: 700, frameH: 950 });
    for (const p of c) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(700); expect(p.y).toBeLessThanOrEqual(950); }
    expect(bleedFitsFrame(rectQuad(30, 30, 680, 920), 720, 960)).toBe(true);
  });
});
