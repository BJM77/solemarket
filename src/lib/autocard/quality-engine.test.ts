// @vitest-environment node
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import path from 'node:path';
import { laplacianVariance, toGray, type Detection } from './detect';
import { CARD_ASPECT, dist, orderCorners, orderPortrait, polygonArea, type Pt, type Quad } from './geometry';
import { analyseFrame } from './frame-analysis';
import { CaptureGate, DEFAULT_GATE, LOCK } from './gate';
import { guideRoi } from './ghost-guide';
import { analyseLighting } from './lighting';
import { CARD_BORDER_MM, paddedOutputSize, rectifyCard } from './rectify';
import { warpQuad } from './warp';
import { MAX_UNIT } from './hires-capture';
import {
  cardSharpness, glareMessage, glareRegion, manualShotIssue, MANUAL_MIN_SHARP, MotionMeter, motionBetween, motionThumb,
  MSG, qualityScore, quadLaplacianVariance, type QualityInput,
} from './quality';
import { ORIGINAL_MAX_BYTES, planCaptureOriginals, settleWithin } from './originals';

const NOTES = path.join(__dirname, '__fixtures__'); // Ben's slab-1..3 screenshots (photos of the phone screen)
const FIX = path.join(__dirname, '__fixtures__');
const rect = (x0: number, y0: number, x1: number, y1: number): Quad => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** Card-shaped rectangle (w x h) centred on (cx, cy), rotated by `deg` (clockwise on screen). TL, TR, BR, BL. */
function rotatedCard(deg: number, cx = 400, cy = 400, w = 252, h = 352): Quad {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const)
    .map(([x, y]) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c })) as Quad;
}
const signedArea = (q: Pt[]) => q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y; }, 0) / 2;
function permutations<T>(a: T[]): T[][] { return a.length <= 1 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])); }

/* ---------------------------------------------------------------- 1. corner order */
describe('orderCorners (rotation robust)', () => {
  for (const deg of [0, 10, 30, 44, 45, 46, 60, -20, -45, -60]) {
    it(`card rotated ${deg}°: TL-TR is the top short edge, clockwise, for every input order`, () => {
      const q = rotatedCard(deg);
      for (const p of permutations([0, 1, 2, 3])) {
        const o = orderCorners(p.map((i) => q[i]))!;
        expect(o).not.toBeNull();
        expect(signedArea(o)).toBeGreaterThan(0); // clockwise on screen (y down)
        expect((dist(o[0], o[1]) + dist(o[3], o[2])) / 2).toBeCloseTo(252, 3); // top/bottom are the short edges
        expect((o[0].y + o[1].y) / 2).toBeLessThan((o[3].y + o[2].y) / 2); // top edge above bottom edge
      }
      // Up to 45° either way the card's own TL stays TL (past that the other short edge is higher).
      if (Math.abs(deg) < 45) expect(orderCorners(q)!.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual(q.map((p) => [Math.round(p.x), Math.round(p.y)]));
    });
  }
  it('a y-sort would scramble a 45° card; orderCorners does not', () => {
    const q = rotatedCard(45);
    const ys = [...q].sort((a, b) => a.y - b.y);
    const naive = [ys[0], ys[1], ys[3], ys[2]]; // "top two, then bottom two" as in the sample code
    // the naive order self-intersects (opposite-sign triangle areas) or loses the card shape
    const o = orderCorners(naive)!;
    expect(Math.abs(signedArea(o))).toBeCloseTo(polygonArea(q), 3);
    expect(signedArea(o)).toBeGreaterThan(0);
  });
  it('degenerate input returns null, orderPortrait still rejects landscape', () => {
    expect(orderCorners([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }])).toBeNull();
    expect(orderCorners([{ x: 0, y: 0 }])).toBeNull();
    expect(orderPortrait(rotatedCard(90))).toBeNull();
    expect(orderCorners(rotatedCard(90))).not.toBeNull();
    expect(orderPortrait(rotatedCard(30))).not.toBeNull();
  });
});

/* ---------------------------------------------------------------- 2. rectify */
function rotatedCardScene(deg: number, W = 800, H = 800) {
  const q = rotatedCard(deg, W / 2, H / 2);
  const px = new Uint8ClampedArray(W * H * 4).fill(230);
  // inverse-map each pixel into card coordinates: red top band, blue bottom band, grey body
  const a = (-deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - W / 2, dy = y + 0.5 - H / 2;
    const u = dx * c - dy * s + 126, v = dx * s + dy * c + 176;
    if (u < 0 || u >= 252 || v < 0 || v >= 352) continue;
    const i = (y * W + x) * 4;
    if (v < 40) { px[i] = 220; px[i + 1] = 20; px[i + 2] = 20; } else if (v > 312) { px[i] = 20; px[i + 1] = 20; px[i + 2] = 220; } else { px[i] = px[i + 1] = px[i + 2] = 120; }
  }
  return { px, W, H, q };
}
describe('rectifyCard (homography to native resolution, with a 2 mm bleed: 89x65 card -> 93x69 capture)', () => {
  it('straightens a card rotated 30° upright at its own size, card exactly 65:89 inside a 2 mm bleed', () => {
    const { px, W, H, q } = rotatedCardScene(30);
    const shuffled = [q[2], q[0], q[3], q[1]] as Quad;
    const r = rectifyCard(px, W, H, shuffled);
    const cw = r.cardRect.x1 - r.cardRect.x0, ch = r.cardRect.y1 - r.cardRect.y0;
    expect(cw / ch).toBeCloseTo(65 / 89, 5);
    expect(ch).toBeLessThanOrEqual(352); // card never larger than in the photo
    expect(ch).toBeGreaterThanOrEqual(352 - 89);
    // same pad in mm on every side: 3/63 of the card width = 3/88 of its height
    expect(r.cardRect.x0).toBe(r.cardRect.y0);
    expect(r.ow - r.cardRect.x1).toBe(r.cardRect.x0);
    expect(r.oh - r.cardRect.y1).toBe(r.cardRect.y0);
    expect(r.cardRect.x0 / cw).toBeCloseTo(CARD_BORDER_MM / 65, 5);
    expect(r.ow / r.oh).toBeCloseTo(69 / 93, 5);
    const at = (x: number, y: number) => { const i = (y * r.ow + x) * 4; return [r.px[i], r.px[i + 1], r.px[i + 2]]; };
    const p = r.cardRect.x0;
    expect(at(r.ow >> 1, p + 8)[0]).toBeGreaterThan(180); // red band at the top of the card
    expect(at(r.ow >> 1, r.cardRect.y1 - 8)[2]).toBeGreaterThan(180); // blue band at the bottom
    expect(at(r.ow >> 1, r.oh >> 1)).toEqual([120, 120, 120]);
    // the border shows the bench around the card on all four sides
    for (const [x, y] of [[r.ow >> 1, 2], [r.ow >> 1, r.oh - 3], [2, r.oh >> 1], [r.ow - 3, r.oh >> 1]]) expect(at(x, y)).toEqual([230, 230, 230]);
  });
  it('border past the photo edge repeats the edge instead of garbage', () => {
    // card fills the whole frame: every border pixel lies outside the source
    const W = 189, H = 264, px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; px[i] = 200; px[i + 1] = x < 95 ? 50 : 150; px[i + 2] = 10; px[i + 3] = 255; }
    const r = rectifyCard(px, W, H, rect(0, 0, W, H));
    for (let i = 0; i < r.px.length; i += 4) { expect(r.px[i]).toBe(200); expect(r.px[i + 2]).toBe(10); expect(r.px[i + 3]).toBe(255); }
    const at = (x: number, y: number) => r.px[(y * r.ow + x) * 4 + 1];
    expect(at(0, 0)).toBe(50); expect(at(r.ow - 1, r.oh - 1)).toBe(150); // nearest edge colour
  });
  it('padded output stays inside the 1890 x 2640 cap and keeps full detail', () => {
    const big = rectifyCard(new Uint8ClampedArray(4000 * 4000 * 4), 4000, 4000, rect(100, 100, 100 + 63 * 50, 100 + 88 * 40));
    expect(big.ow).toBeLessThanOrEqual(MAX_UNIT * 69);
    expect(big.oh).toBeLessThanOrEqual(MAX_UNIT * 93);
    expect([big.ow, big.oh]).toEqual([28 * 69, 28 * 93]);
    const mid = rectifyCard(new Uint8ClampedArray(3000 * 3000 * 4), 3000, 3000, rect(400, 400, 400 + 63 * 20, 400 + 88 * 20));
    expect([mid.ow, mid.oh]).toEqual([19 * 69, 19 * 93]);
    expect(mid.cardRect).toEqual({ x0: 38, y0: 38, x1: 38 + 19 * 65, y1: 38 + 19 * 89 });
    expect(paddedOutputSize(rect(0, 0, 65 * 20, 89 * 20), 0)).toMatchObject({ ow: 1300, oh: 1780, pad: 0 });
  });
  it('rejects a degenerate quad', () => {
    expect(() => rectifyCard(new Uint8ClampedArray(16), 2, 2, [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 1 }] as Quad)).toThrow();
  });
  it('slab-1 still: native-size card plus the holder around it in the border', async () => {
    const { data, info } = await sharp(path.join(NOTES, 'slab-1.jpg')).extract({ left: 111, top: 0, width: 962, height: 1663 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const src = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
    const k = 962 / 320; // fixture card rect is in the 320 px copy
    const q = rect(37 * k, 119 * k, 303 * k, 479 * k);
    const r = rectifyCard(src, info.width, info.height, q);
    const ch = r.cardRect.y1 - r.cardRect.y0;
    expect(ch).toBeGreaterThan(1039); // more detail than the sample code's fixed 744 x 1039
    expect(ch).toBeLessThanOrEqual(Math.round(360 * k));
    // the card part is exactly the unpadded warp of the same quad (the border is extra, not a shrink)
    const plain = warpQuad(src, info.width, info.height, r.quad, r.cardRect.x1 - r.cardRect.x0, ch);
    let diff = 0, n = 0;
    for (let y = 10; y < ch - 10; y += 37) for (let x = 10; x < r.cardRect.x1 - r.cardRect.x0 - 10; x += 29) {
      const a = (y * (r.cardRect.x1 - r.cardRect.x0) + x) * 4, b = ((y + r.cardRect.y0) * r.ow + x + r.cardRect.x0) * 4;
      diff += Math.abs(plain[a] - r.px[b]); n++;
    }
    expect(diff / n).toBeLessThan(2);
    // card-only checks still read the card, not the border: the unpadded validation copy passes
    // and card sharpness from the source quad is unchanged by the border
    const g = toGray(src, info.width, info.height);
    expect(cardSharpness(g, info.width, info.height, r.quad).overall).toBeCloseTo(cardSharpness(g, info.width, info.height, q).overall, 6);
  });
});

/* ---------------------------------------------------------------- 3. card-only sharpness */
function tableAndCard(blurCard: boolean, W = 320, H = 440) {
  const g = new Uint8Array(W * H);
  let seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 256);
  for (let i = 0; i < g.length; i++) g[i] = rnd(); // very sharp, busy table (wood grain / speckle)
  const q = rotatedCard(25, W / 2, H / 2, 150, 210);
  const inside = (x: number, y: number) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); if (c !== 0) { const t = c > 0 ? 1 : -1; if (s && t !== s) return false; s = t; } } return true; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inside(x + 0.5, y + 0.5)) continue;
    // card artwork: blocky pattern (crisp) or a smooth gradient (as if out of focus)
    g[y * W + x] = blurCard ? 90 + Math.round(30 * Math.sin(x / 9) * Math.sin(y / 11)) : (((x >> 2) + (y >> 2)) % 2 ? 200 : 40);
  }
  return { g, W, H, q };
}
describe('cardSharpness (inside the card only)', () => {
  it('a sharp table no longer lets a blurry card pass', () => {
    const blurry = tableAndCard(true), crisp = tableAndCard(false);
    const xs = blurry.q.map((p) => p.x), ys = blurry.q.map((p) => p.y);
    const bboxOld = laplacianVariance(blurry.g, blurry.W, blurry.H, { x0: Math.min(...xs) | 0, y0: Math.min(...ys) | 0, x1: Math.max(...xs) | 0, y1: Math.max(...ys) | 0 });
    const blurryNew = cardSharpness(blurry.g, blurry.W, blurry.H, blurry.q).overall;
    const crispNew = cardSharpness(crisp.g, crisp.W, crisp.H, crisp.q).overall;
    expect(bboxOld).toBeGreaterThan(DEFAULT_GATE.minSharpness); // old measure: the table made it look sharp
    expect(blurryNew).toBeLessThan(bboxOld / 3);
    expect(crispNew).toBeGreaterThan(DEFAULT_GATE.minSharpness);
    expect(crispNew).toBeGreaterThan(blurryNew * 3);
  });
  it('quad mask matches the bounding box for an upright card on a plain bench', () => {
    const W = 200, H = 260, g = new Uint8Array(W * H).fill(235);
    for (let y = 40; y < 220; y++) for (let x = 40; x < 160; x++) g[y * W + x] = ((x >> 2) + (y >> 2)) % 2 ? 180 : 60;
    const a = quadLaplacianVariance(g, W, H, rect(40, 40, 160, 220), 0);
    const b = laplacianVariance(g, W, H, { x0: 40, y0: 40, x1: 160, y1: 220 });
    expect(a / b).toBeGreaterThan(0.9); expect(a / b).toBeLessThan(1.1);
  });
  it('one soft corner is the weakest patch', () => {
    const W = 320, H = 440, g = new Uint8Array(W * H).fill(235);
    const q = rect(60, 60, 260, 340);
    for (let y = 60; y < 340; y++) for (let x = 60; x < 260; x++) g[y * W + x] = ((x >> 2) + (y >> 2)) % 2 ? 200 : 40;
    // smear the bottom-right corner region (and its edge) into a soft ramp
    for (let y = 300; y < 370; y++) for (let x = 220; x < 290; x++) g[y * W + x] = 140;
    const cs = cardSharpness(g, W, H, q);
    expect(cs.min).toBe(cs.corners[2]);
    expect(cs.corners[2]).toBeLessThan(cs.corners[0] * 0.2);
    expect(cs.cornerBlurry).toBe(true);
  });
});

/* ---------------------------------------------------------------- 4. stability */
async function slabRgba(file: string, shiftPx = 0, bright = 0) {
  const m = await sharp(path.join(NOTES, file)).metadata();
  const k = m.width! / 320;
  const { data, info } = await sharp(path.join(NOTES, file))
    .extract({ left: 20 + Math.round(shiftPx * k), top: 20, width: m.width! - 80, height: m.height! - 40 }).resize(320)
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = new Uint8ClampedArray(data);
  if (bright) for (let i = 0; i < px.length; i += 4) { px[i] = Math.min(255, px[i] + bright); px[i + 1] = Math.min(255, px[i + 1] + bright); px[i + 2] = Math.min(255, px[i + 2] + bright); }
  return { px, w: info.width, h: info.height };
}
describe('MotionMeter (whole frame still)', () => {
  it('still = 0, exposure change ignored, movement measured (slab-1..3)', async () => {
    for (const f of ['slab-1.jpg', 'slab-2.jpg', 'slab-3.jpg']) {
      const a = await slabRgba(f), same = await slabRgba(f, 0, 10), moved = await slabRgba(f, 8);
      const mm = new MotionMeter();
      expect(mm.update(a.px, a.w, a.h)).toBeNaN();
      expect(mm.update(same.px, same.w, same.h)).toBeLessThan(0.6); // brighter, not moved
      const m = mm.update(moved.px, moved.w, moved.h);
      expect(m).toBeGreaterThan(LOCK.motionEnter);
    }
  });
  it('a 1 px wobble stays under the enter threshold', async () => {
    const a = await slabRgba('slab-1.jpg'), b = await slabRgba('slab-1.jpg', 1);
    expect(motionBetween(motionThumb(a.px, a.w, a.h).t, motionThumb(b.px, b.w, b.h).t)).toBeLessThan(LOCK.motionEnter);
  });
});

const W = 320, H = 427;
const card = (s = 2.6): Quad => rect(W / 2 - 31.5 * s, H / 2 - 44 * s, W / 2 + 31.5 * s, H / 2 + 44 * s);
const det = (q: Quad | null = card()): Detection => ({ quad: q, fill: q ? (63 * 88 * 2.6 * 2.6) / (W * H) : 0, backgroundCoverage: q ? 0.5 : 1, bgLuma: 240, width: W, height: H, surround: 1 });
describe('CaptureGate: N still frames before auto capture', () => {
  it('needs minStableFrames passing frames in a row, even once the hold time is up', () => {
    const g = new CaptureGate({ ...DEFAULT_GATE, stableMs: 200 }); let fired = -1;
    for (let i = 0; i < 20 && fired < 0; i++) if (g.update(det(), 500, i * 100, undefined, { motion: 1 }).ok) fired = i;
    // time alone would fire on frame index 2 (200 ms); the run of still frames holds it to index 4
    expect(fired).toBe(LOCK.minStableFrames - 1);
  });
  it('a moving frame breaks the run: reason unstable, plain message, and capture waits for a fresh run', () => {
    const g = new CaptureGate(); let t = 0;
    for (; t < 1000; t += 100) expect(g.update(det(), 500, t, undefined, { motion: 1 }).ok).toBe(false);
    const moved = g.update(det(), 500, t, undefined, { motion: 20 }); t += 100;
    expect(moved).toMatchObject({ ok: false, reason: 'unstable', message: MSG.steady });
    let n = 0, st;
    do { st = g.update(det(), 500, t, undefined, { motion: 1 }); t += 100; n++; } while (!st.ok && n < 30);
    expect(st.ok).toBe(true);
    expect(n).toBeGreaterThanOrEqual(LOCK.minStableFrames);
  });
  it('blurry card and a soft corner both say "Hold steady — capturing when sharp"', () => {
    expect(new CaptureGate().update(det(), 5, 0)).toMatchObject({ reason: 'blurry', message: MSG.steady });
    expect(new CaptureGate().update(det(), 500, 0, undefined, { cornerBlurry: true })).toMatchObject({ reason: 'blurry', message: MSG.steady });
  });
  it('every gate state carries a 0-100 quality score', () => {
    const st = new CaptureGate().update(det(), 500, 0, { glare: 0, edgeGlare: 0, clippedShare: 0, meanLuma: 140, medianLuma: 140 }, { motion: 0.5 });
    expect(st.quality!.score).toBeGreaterThanOrEqual(80);
    expect(new CaptureGate().update(det(null), 0, 0).quality!.score).toBe(0);
  });
});

/* ---------------------------------------------------------------- 5. quality score */
const good: QualityInput = {
  quad: card(), width: W, height: H, sharp: 200, minSharp: 60, fill: 0.5, minFill: 0.25, maxFill: 0.85,
  centreOffset: 0, maxCentreOffset: 0.12, glare: 0, edgeGlare: 0, maxGlare: 0.012, maxEdgeGlare: 0.02,
  meanLuma: 140, minLuma: 45, motion: 0.5, maxMotion: 5, stableFrames: 5, minStableFrames: 5,
};
describe('qualityScore', () => {
  it('a good shot scores 80+ with no reasons', () => {
    const r = qualityScore(good);
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.reasons).toEqual([]);
  });
  it('blur, glare, size and movement each cost points and say what to do', () => {
    const blur = qualityScore({ ...good, sharp: 20 });
    expect(blur.score).toBeLessThan(80); expect(blur.reasons).toContain(MSG.steady);
    const glare = qualityScore({ ...good, glare: 0.05, glareAt: { u: 0.1, v: 0.15 } });
    expect(glare.score).toBeLessThan(qualityScore(good).score); expect(glare.reasons).toContain('Tilt slightly to remove glare top-left');
    expect(qualityScore({ ...good, fill: 0.1 }).reasons[0]).toBe(MSG.closer);
    expect(qualityScore({ ...good, fill: 0.95 }).reasons[0]).toBe(MSG.back);
    expect(qualityScore({ ...good, motion: 15 }).reasons).toContain(MSG.steady);
    expect(qualityScore({ ...good, meanLuma: 20 }).reasons).toContain(MSG.dark);
  });
  it('cut-off card caps at 20; no card is 0', () => {
    const c = qualityScore({ ...good, clipped: true });
    expect(c.score).toBeLessThanOrEqual(20); expect(c.reasons[0]).toBe(MSG.clipped);
    expect(qualityScore({ ...good, quad: null })).toMatchObject({ score: 0, reasons: [MSG.noCard] });
  });
  it('glare is located on the card in words', () => {
    expect(glareRegion({ u: 0.1, v: 0.1 })).toBe('top-left');
    expect(glareRegion({ u: 0.9, v: 0.5 })).toBe('right');
    expect(glareRegion({ u: 0.5, v: 0.5 })).toBe('centre');
    expect(glareMessage({ u: 0.5, v: 0.9 })).toBe('Tilt slightly to remove glare bottom');
    expect(glareMessage(null, true)).toBe('Tilt slightly to remove glare on the edge');
  });
  it('analyseLighting reports where the reflection is (card coordinates, even when rotated)', () => {
    const w = 400, h = 500, g = new Uint8Array(w * h).fill(30);
    const q = rect(100, 80, 300, 360);
    for (let y = 80; y < 360; y++) for (let x = 100; x < 300; x++) g[y * w + x] = 120;
    for (let y = 105; y < 135; y++) for (let x = 125; x < 160; x++) g[y * w + x] = 255; // hot spot top-left
    const l = analyseLighting(g, w, h, q);
    expect(l.glare).toBeGreaterThan(0);
    expect(glareRegion(l.glareAt)).toBe('top-left');
  });
});

/* ---------------------------------------------------------------- 6. manual shutter */
describe('manualShotIssue', () => {
  it('refuses obviously blurry or cut-off shots, accepts the rest', () => {
    expect(manualShotIssue({ quad: card(), clipped: false, sharp: MANUAL_MIN_SHARP - 1 })?.kind).toBe('blurry');
    expect(manualShotIssue({ quad: card(), clipped: true, sharp: 500 })?.kind).toBe('clipped');
    expect(manualShotIssue({ quad: card(), clipped: false, sharp: 100 })).toBeNull();
    expect(manualShotIssue({ quad: null, clipped: false, sharp: 0 })).toBeNull(); // no card found: seller crops by hand
  });
});

/* ---------------------------------------------------------------- 7. originals */
describe('capture originals', () => {
  it('plans uploads under products/{uid}/originals, skipping missing / oversize stills', () => {
    const jpg = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });
    const big = { size: ORIGINAL_MAX_BYTES, type: 'image/jpeg' } as Blob;
    expect(planCaptureOriginals('u1', { front: jpg, back: jpg }, 5).map((o) => o.path)).toEqual(['products/u1/originals/5-front.jpg', 'products/u1/originals/5-back.jpg']);
    expect(planCaptureOriginals('u1', { front: jpg, back: null }, 5).map((o) => o.side)).toEqual(['front']);
    expect(planCaptureOriginals('u1', { front: big }, 5)).toEqual([]);
    expect(planCaptureOriginals('../x', { front: jpg }, 5)[0].path).toBe('products/x/originals/5-front.jpg');
    expect(planCaptureOriginals('', { front: jpg })).toEqual([]);
  });
  it('waits for a still that is still encoding, but not forever', async () => {
    expect(await settleWithin(Promise.resolve(1), 50)).toBe(1);
    expect(await settleWithin(new Promise(() => {}), 20)).toBeNull();
    expect(await settleWithin(Promise.reject(new Error('x')), 50)).toBeNull();
    expect(await settleWithin(undefined)).toBeNull();
  });
});

/* ---------------------------------------------------------------- 8. fixtures end to end */
describe('Ben\'s slab fixture through the quality engine', () => {
  it('slab-holder-1 in hard-sleeve mode: card found, sharpness on the card, sensible score', async () => {
    const { data, info } = await sharp(path.join(FIX, 'slab-holder-1.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
    const a = analyseFrame(px, info.width, info.height, 'auto', 'hard', guideRoi(info.width, info.height, 'hard'));
    expect(a.d.quad).not.toBeNull();
    expect(a.sharp).toBeGreaterThan(0);
    expect(a.sharp).toBeCloseTo(cardSharpness(toGray(px, info.width, info.height), info.width, info.height, a.d.quad!).overall, 6);
    const st = new CaptureGate().update(a.d, a.sharp, 0, a.light, { motion: 0.5, cornerBlurry: a.cornerBlurry });
    expect(st.quality!.score).toBeGreaterThan(40);
    expect(st.quality!.reasons).not.toContain(MSG.clipped);
    expect(Math.abs(a.d.quad![1].x - a.d.quad![0].x) / Math.abs(a.d.quad![3].y - a.d.quad![0].y)).toBeCloseTo(CARD_ASPECT, 1);
  });
});
