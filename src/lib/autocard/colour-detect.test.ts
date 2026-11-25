import { describe, it, expect } from 'vitest';
import { detectCard, detectCardRgba, toGray } from './detect';
import { analyseFrame } from './frame-analysis';
import { CaptureGate, gateConfigFor } from './gate';

const W = 320, H = 427;
const CARD = { x0: 70, y0: 88, x1: 249, y1: 338 }; // 179 x 250 = 63:88 portrait

/** Cream/yellow-bordered card on a pale speckled bench top: about the same brightness, different colour. */
function frame(withCard = true, seed = 11): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let c: [number, number, number];
    const inCard = withCard && x >= CARD.x0 && x < CARD.x1 && y >= CARD.y0 && y < CARD.y1;
    if (inCard) {
      const art = x > CARD.x0 + 14 && x < CARD.x1 - 14 && y > CARD.y0 + 14 && y < CARD.y1 - 60;
      c = art ? ((Math.floor(x / 10) + Math.floor(y / 14)) % 2 ? [120, 90, 160] : [235, 200, 90]) : [228, 205, 125];
    } else {
      c = rnd() < 0.12 ? [185, 185, 198] : [214, 214, 222];
    }
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return px;
}

describe('colour fallback detection', () => {
  it('brightness alone misses a cream card on a pale bench; colour finds it', () => {
    const rgba = frame(), g = toGray(rgba, W, H);
    expect(detectCard(g, W, H, 'auto', 40).quad).toBeNull();
    const d = detectCardRgba(rgba, g, W, H, 'auto', 40);
    expect(d.colour).toBe(true);
    expect(d.quad).not.toBeNull();
    const xs = d.quad!.map((p) => p.x), ys = d.quad!.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(CARD.x0, -1);
    expect(Math.max(...xs)).toBeCloseTo(CARD.x1, -1);
    expect(Math.min(...ys)).toBeCloseTo(CARD.y0, -1);
    expect(Math.max(...ys)).toBeCloseTo(CARD.y1, -1);
  });

  it('an empty speckled bench is still "no card"', () => {
    const rgba = frame(false);
    expect(detectCardRgba(rgba, toGray(rgba, W, H), W, H, 'auto', 40).quad).toBeNull();
  });

  it('hard sleeve mode stays brightness-only', () => {
    const rgba = frame();
    expect(detectCardRgba(rgba, toGray(rgba, W, H), W, H, 'auto', 40, { sleeve: 'hard' }).colour).toBeUndefined();
  });

  it('auto capture locks on it through the normal analysis + gate path', () => {
    const a = analyseFrame(frame(), W, H, 'auto', 'none');
    expect(a.d.quad).not.toBeNull();
    const g = new CaptureGate(gateConfigFor('none'));
    let okAt: number | null = null;
    let st: any;
    for (let t = 0; t <= 5000 && okAt === null; t += 100) { st = g.update(a.d, a.sharp, t, a.light); if (st.ok) okAt = t; }
    expect(okAt).not.toBeNull();
  });
});
