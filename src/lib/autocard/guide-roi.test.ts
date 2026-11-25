import { describe, expect, it } from 'vitest';
import { detectCardRgba, toGray, trimEdgeToEdgeBands } from './detect';
import { analyseFrame, detectCardInRoi } from './frame-analysis';
import { guideQuads, guideRoi, quadIoU } from './ghost-guide';
import type { Quad } from './geometry';
import { locateCard } from './pipeline';

// Portrait analysis frame, as the 320px preview of a phone held upright.
const W = 320, H = 569;
const rect = (x0: number, y0: number, x1: number, y1: number): Quad => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** Light bench, a textured dark card inside the guide, and optional distractions. */
function scene(opts: { bottomSurfaceFrom?: number; bottomBar?: boolean; card?: Quad } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  const o = guideQuads(W, H, 'none').outline;
  // Card ~94% of the guide, centred in it.
  const gw = o[1].x - o[0].x, gh = o[3].y - o[0].y;
  const card = opts.card ?? rect(o[0].x + gw * 0.03, o[0].y + gh * 0.03, o[1].x - gw * 0.03, o[3].y - gh * 0.03);
  const [cx0, cy0, cx1, cy1] = [card[0].x, card[0].y, card[2].x, card[2].y];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 218;
    if (opts.bottomSurfaceFrom !== undefined && y >= opts.bottomSurfaceFrom) v = 70; // darker table / mat edge
    if (opts.bottomBar && y >= H - 14) v = 20; // hard edge at the very bottom of the screen
    if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) v = ((x >> 3) + (y >> 3)) % 2 ? 60 : 85;
    const i = (y * W + x) * 4;
    px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
  }
  return { px, card, roi: guideRoi(W, H, 'none') };
}

/** The card sits right at the edge of a darker surface that runs to the bottom of the screen. */
const surfaceScene = () => { const c = scene().card; return scene({ bottomSurfaceFrom: Math.ceil(c[2].y) }); };

describe('guideRoi', () => {
  it('is the guide outline plus a small margin, inside the frame', () => {
    const o = guideQuads(W, H, 'none').outline, r = guideRoi(W, H, 'none');
    expect(r.x0).toBeLessThanOrEqual(o[0].x); expect(r.y0).toBeLessThanOrEqual(o[0].y);
    expect(r.x1).toBeGreaterThanOrEqual(o[1].x); expect(r.y1).toBeGreaterThanOrEqual(o[3].y);
    expect(r.x0).toBeGreaterThanOrEqual(0); expect(r.y0).toBeGreaterThanOrEqual(0);
    expect(r.x1).toBeLessThanOrEqual(W); expect(r.y1).toBeLessThanOrEqual(H);
    // The bottom of the screen is outside the search area.
    expect(r.y1).toBeLessThan(H - 20);
  });
  it('works for landscape frames and every sleeve', () => {
    for (const s of ['none', 'soft', 'hard'] as const) {
      const r = guideRoi(320, 240, s);
      expect(r.x1 - r.x0).toBeGreaterThan(0); expect(r.y1).toBeLessThanOrEqual(240);
    }
  });
});

describe('card detection limited to the guide', () => {
  it('a darker surface right below the card: whole-frame detection grabs the bottom of the screen, the guide search finds the card', () => {
    const s = surfaceScene();
    const whole = detectCardRgba(s.px, toGray(s.px, W, H), W, H, 'auto', 40, {});
    // The old behaviour: the quad runs to the bottom of the frame (or is flagged cut off).
    expect(!whole.quad || whole.clipped || Math.max(...whole.quad.map((p) => p.y)) > H - 10).toBe(true);
    const d = detectCardInRoi(s.px, W, H, 'auto', 'none', s.roi);
    expect(d.quad).not.toBeNull();
    expect(d.clipped).toBeFalsy();
    expect(quadIoU(d.quad!, s.card)).toBeGreaterThan(0.9);
    expect(d.width).toBe(W); expect(d.height).toBe(H);
  });
  it('a strong edge at the very bottom of the screen is ignored', () => {
    const s = scene({ bottomBar: true });
    const d = detectCardInRoi(s.px, W, H, 'auto', 'none', s.roi);
    expect(quadIoU(d.quad!, s.card)).toBeGreaterThan(0.9);
    expect(d.clipped).toBeFalsy();
  });
  it('fill and background coverage keep their full-frame meaning for the gate', () => {
    const s = scene();
    const whole = detectCardRgba(s.px, toGray(s.px, W, H), W, H, 'auto', 40, {});
    const d = detectCardInRoi(s.px, W, H, 'auto', 'none', s.roi);
    expect(d.fill).toBeCloseTo(whole.fill, 2);
    expect(d.backgroundCoverage).toBeCloseTo(whole.backgroundCoverage, 2);
  });
  it('a card running past the guide area is reported clipped (never auto-captured)', () => {
    const s = scene({ card: rect(40, 40, 290, 540) });
    const d = detectCardInRoi(s.px, W, H, 'auto', 'none', s.roi);
    expect(!d.quad || d.clipped).toBe(true);
  });
  it('analyseFrame passes the guide area through (worker and main thread share it)', () => {
    const t = surfaceScene();
    const a = analyseFrame(t.px, W, H, 'auto', 'none', t.roi);
    expect(a.d.quad).not.toBeNull();
    expect(quadIoU(a.d.quad!, t.card)).toBeGreaterThan(0.9);
    expect(a.light).toBeDefined();
    expect(a.sharp).toBeGreaterThan(0);
  });
  it('full-res locateCard without a hint also searches only the guide', () => {
    const t = surfaceScene();
    const loc = locateCard(toGray(t.px, W, H), W, H, 'auto', null, 320, 'none', (w, h) => guideRoi(w, h, 'none'));
    expect(loc).not.toBeNull();
    expect(quadIoU(loc!.quad, t.card)).toBeGreaterThan(0.85);
  });
});

describe('trimEdgeToEdgeBands', () => {
  it('clears full-width rows and full-height columns, keeps a card blob', () => {
    const w = 50, h = 60, m = new Uint8Array(w * h);
    for (let y = 10; y < 40; y++) for (let x = 10; x < 40; x++) m[y * w + x] = 1; // card
    for (let x = 0; x < w; x++) for (let y = 50; y < 55; y++) m[y * w + x] = 1; // band
    trimEdgeToEdgeBands(m, w, h);
    expect(m[52 * w + 25]).toBe(0);
    expect(m[20 * w + 20]).toBe(1);
  });
});
