// @vitest-environment node
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import path from 'node:path';
import { detectCardRgba, toGray } from './detect';
import { analyseFrame, detectCardInRoi } from './frame-analysis';
import { CaptureGate, gateConfigFor } from './gate';
import { guideQuads, guideRoi, quadIoU } from './ghost-guide';
import type { Quad } from './geometry';
import { findGuidedCard } from './guided-rect';
import type { Sleeve } from './sleeve';

const rect = (x0: number, y0: number, x1: number, y1: number): Quad => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const SLEEVES: Sleeve[] = ['none', 'soft', 'hard'];

/**
 * Synthetic phone preview (320 x 569): a silver-bordered card inside a thick clear one-touch
 * holder with a dark base, standing on a white surface. The card fills ~90% of the guide and
 * the holder's plastic and base run past the guide area (as in Ben's LeBron Prizm shots).
 */
function holderScene(W = 320, H = 569) {
  const o = guideQuads(W, H, 'none').outline;
  const gw = o[1].x - o[0].x, gh = o[3].y - o[0].y;
  const cw = Math.round(gw * 0.9), chh = Math.round(cw * 88 / 63);
  const cx0 = Math.round(W / 2 - cw / 2), cy0 = Math.round(o[0].y + (gh - chh) / 2);
  const card = rect(cx0, cy0, cx0 + cw, cy0 + chh);
  const hx0 = 6, hx1 = W - 6, hy0 = cy0 - 26, hy1 = cy0 + chh + 70; // holder, wider than the guide area
  const baseY = cy0 + chh + 8; // dark base starts just under the card and runs off the guide area
  const px = new Uint8ClampedArray(W * H * 4);
  let seed = 7; const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 7) - 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 228; // white bench
    const inHolder = x >= hx0 && x < hx1 && y >= hy0 && y < hy1;
    if (inHolder) {
      v = 214; // clear plastic over white: a touch greyer
      // Thick refracting rim: dark where it bends the light, bright glare streaks elsewhere.
      if (x - hx0 < 5 || hx1 - x <= 5 || y - hy0 < 5) v = ((x + y) >> 5) % 2 ? 150 : 236;
      if (y >= baseY) v = 45; // dark base
    }
    const inCard = x >= cx0 && x < cx0 + cw && y >= cy0 && y < cy0 + chh;
    if (inCard) {
      const bx = Math.min(x - cx0, cx0 + cw - 1 - x), by = Math.min(y - cy0, cy0 + chh - 1 - y);
      // Card edge (thickness / shadow line), low-contrast silver border, busy artwork.
      v = bx < 2 || by < 2 ? 150 : bx < 14 || by < 14 ? 200 : ((x >> 4) + (y >> 4)) % 2 ? 70 : 150;
    }
    v += noise();
    const i = (y * W + x) * 4;
    px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
  }
  return { px, W, H, card };
}

describe('card in a thick clear holder with a dark base (synthetic)', () => {
  it('blob detection alone fails on it (the bug): holder + base reads as a cut-off card', () => {
    const s = holderScene();
    const roi = guideRoi(s.W, s.H, 'none');
    const crop = { w: roi.x1 - roi.x0, h: roi.y1 - roi.y0 };
    const c = new Uint8ClampedArray(crop.w * crop.h * 4);
    for (let y = 0; y < crop.h; y++) c.set(s.px.subarray(((roi.y0 + y) * s.W + roi.x0) * 4, ((roi.y0 + y) * s.W + roi.x1) * 4), y * crop.w * 4);
    const d = detectCardRgba(c, toGray(c, crop.w, crop.h), crop.w, crop.h, 'auto', 40, { sleeve: 'none', trimBands: true });
    const wrong = !d.quad || d.clipped || quadIoU(d.quad.map((p) => ({ x: p.x + roi.x0, y: p.y + roi.y0 })) as Quad, s.card) < 0.85;
    expect(wrong).toBe(true);
  });
  for (const sleeve of SLEEVES) {
    it(`finds the card's own edge, not clipped, in ${sleeve} mode`, () => {
      const s = holderScene();
      const d = detectCardInRoi(s.px, s.W, s.H, 'auto', sleeve, guideRoi(s.W, s.H, sleeve));
      expect(d.quad).not.toBeNull();
      expect(quadIoU(d.quad!, s.card)).toBeGreaterThan(0.9);
      expect(d.clipped).toBeFalsy();
    });
    it(`passes the capture gate geometry checks in ${sleeve} mode`, () => {
      const s = holderScene();
      const a = analyseFrame(s.px, s.W, s.H, 'auto', sleeve, guideRoi(s.W, s.H, sleeve));
      const st = new CaptureGate(gateConfigFor(sleeve)).update(a.d, a.sharp, 0, a.light);
      // 'unstable' = all checks passed, waiting for the hold timer.
      expect(st.ok || st.reason === 'unstable').toBe(true);
    });
  }
  it('a plain bench with no card finds nothing', () => {
    const W = 320, H = 569, px = new Uint8ClampedArray(W * H * 4);
    let seed = 3;
    for (let i = 0; i < px.length; i += 4) { const v = 226 + ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 9) - 4; px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255; }
    expect(detectCardInRoi(px, W, H, 'auto', 'none', guideRoi(W, H, 'none')).quad).toBeNull();
    expect(findGuidedCard(toGray(px, W, H), W, H, guideRoi(W, H, 'none'))).toBeNull();
  });
  it('slab mode searches a slightly bigger area than no-sleeve mode', () => {
    const a = guideRoi(320, 569, 'none'), b = guideRoi(320, 569, 'hard');
    expect(b.y1 - b.y0).toBeGreaterThan(a.y1 - a.y0);
  });
});

describe("fixture: Ben's LeBron Prizm in a one-touch (phone screenshot, overlays removed)", () => {
  const load = async () => {
    const { data, info } = await sharp(path.join(__dirname, '__fixtures__/slab-holder-1.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { px: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), W: info.width, H: info.height };
  };
  // Card edges measured on the fixture by hand.
  const CARD = rect(37, 119, 303, 479);
  for (const sleeve of ['none', 'hard'] as Sleeve[]) {
    it(`finds the card and the gate accepts it (${sleeve})`, async () => {
      const f = await load();
      const a = analyseFrame(f.px, f.W, f.H, 'auto', sleeve, guideRoi(f.W, f.H, sleeve));
      expect(a.d.quad).not.toBeNull();
      expect(quadIoU(a.d.quad!, CARD)).toBeGreaterThan(0.88);
      expect(a.d.clipped).toBeFalsy();
      const st = new CaptureGate(gateConfigFor(sleeve)).update(a.d, a.sharp, 0, a.light);
      expect(['clipped', 'sleeve', 'no_card', 'not_portrait', 'surround']).not.toContain(st.reason);
    });
  }
});
