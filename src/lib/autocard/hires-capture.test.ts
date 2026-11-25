import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Quad } from './geometry';
import {
  cameraConstraintLadder, frameScore, isLowRes, matReferencedColour, measureFrame, nativeOutputSize,
  openHiResCamera, pickBest, RECOMMENDED_LONG_SIDE, sampleMat, takePhotoWithTimeout, withTimeout,
} from './hires-capture';

const rect = (x: number, y: number, w: number, h: number): Quad => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];

describe('nativeOutputSize', () => {
  it('never upscales: an 880px card stays 880 (was bumped to 1056)', () => {
    const { ow, oh } = nativeOutputSize(rect(0, 0, 630, 880));
    expect(oh).toBe(880);
    expect(ow).toBe(630);
  });
  it('is always exactly 63:88 and never larger than the card on either axis', () => {
    for (const [w, h] of [[300, 420], [633, 880], [700, 880], [630, 950], [1000, 1400], [151, 209], [64, 89]]) {
      const { ow, oh } = nativeOutputSize(rect(10, 20, w, h));
      expect(ow * 88).toBe(oh * 63);
      expect(ow).toBeLessThanOrEqual(w);
      expect(oh).toBeLessThanOrEqual(h);
    }
  });
  it('caps huge cards at 30 units (1890 x 2640)', () => {
    expect(nativeOutputSize(rect(0, 0, 3000, 4200))).toEqual({ ow: 1890, oh: 2640 });
  });
  it('a tilted (non-rectangular) quad uses the average side lengths', () => {
    const q: Quad = [{ x: 0, y: 0 }, { x: 640, y: 10 }, { x: 630, y: 900 }, { x: -5, y: 890 }];
    const { ow, oh } = nativeOutputSize(q);
    expect(ow * 88).toBe(oh * 63);
    expect(oh).toBeLessThanOrEqual(890);
  });
  it('degenerate quads still give a valid (tiny) size', () => {
    const { ow, oh } = nativeOutputSize(rect(0, 0, 0, 0));
    expect(ow).toBe(63); expect(oh).toBe(88);
  });
});

describe('isLowRes', () => {
  it('flags anything under 1600px tall', () => {
    expect(RECOMMENDED_LONG_SIDE).toBe(1600);
    expect(isLowRes(880)).toBe(true);
    expect(isLowRes(1599)).toBe(true);
    expect(isLowRes(1600)).toBe(false);
    expect(isLowRes(2640)).toBe(false);
  });
});

/** W x H RGBA frame: `mat` everywhere, a `card` coloured rectangle in the middle. */
function scene(mat: [number, number, number], card: [number, number, number], W = 240, H = 320) {
  const px = new Uint8ClampedArray(W * H * 4);
  const q = rect(60, 60, 120, 168);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inCard = x >= 60 && x < 180 && y >= 60 && y < 228;
    const c = inCard ? card : mat, i = (y * W + x) * 4;
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return { px, W, H, q };
}
const at = (px: Uint8ClampedArray, W: number, x: number, y: number) => { const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };

describe('sampleMat + matReferencedColour', () => {
  it('a warm-tinted white mat is corrected to neutral, and a red card stays red', () => {
    const { px, W, H, q } = scene([235, 215, 190], [200, 30, 30]);
    const mat = sampleMat(px, W, H, q);
    expect(mat.neutral).toBe(true);
    expect(mat.r).toBeCloseTo(235, 0);
    const res = matReferencedColour(px, mat);
    expect(res.applied).toBe(true);
    const [mr, mg, mb] = at(px, W, 5, 5);
    expect(Math.max(mr, mg, mb) - Math.min(mr, mg, mb)).toBeLessThanOrEqual(3); // mat is neutral now
    const [r, g, b] = at(px, W, 120, 140);
    expect(r).toBeGreaterThan(150);
    expect(r - Math.max(g, b)).toBeGreaterThan(120); // still clearly red
  });
  it('a black mat is not neutral and leaves pixels unchanged', () => {
    const { px, W, H, q } = scene([15, 15, 18], [30, 60, 200]);
    const before = px.slice();
    const mat = sampleMat(px, W, H, q);
    expect(mat.neutral).toBe(false);
    expect(matReferencedColour(px, mat)).toEqual({ applied: false, gains: [1, 1, 1] });
    expect(px).toEqual(before);
  });
  it('a coloured (green) mat is not neutral and leaves pixels unchanged', () => {
    const { px, W, H, q } = scene([40, 160, 70], [200, 30, 30]);
    const before = px.slice();
    const mat = sampleMat(px, W, H, q);
    expect(mat.neutral).toBe(false);
    expect(matReferencedColour(px, mat).applied).toBe(false);
    expect(px).toEqual(before);
  });
  it('ignores the card itself when sampling (a red card does not tint the mat reading)', () => {
    const { px, W, H, q } = scene([200, 200, 200], [255, 0, 0]);
    const mat = sampleMat(px, W, H, q);
    expect(mat.r).toBeCloseTo(200, 0);
    expect(mat.g).toBeCloseTo(200, 0);
  });
});

describe('frame choice', () => {
  it('a clean frame beats a sharper frame with glare', () => {
    const glary = { sharp: 900, glare: 0.04, edgeGlare: 0.01, hasCard: true };
    const clean = { sharp: 600, glare: 0, edgeGlare: 0, hasCard: true };
    expect(pickBest([glary, clean])).toBe(1);
    expect(pickBest([clean, glary])).toBe(0);
  });
  it('a frame without a card loses to one with a card', () => {
    expect(pickBest([{ sharp: 5000, glare: 0, edgeGlare: 0, hasCard: false }, { sharp: 200, glare: 0, edgeGlare: 0, hasCard: true }])).toBe(1);
  });
  it('with no glare, the sharpest wins', () => {
    const m = (s: number) => ({ sharp: s, glare: 0, edgeGlare: 0, hasCard: true });
    expect(pickBest([m(100), m(300), m(200)])).toBe(1);
    expect(frameScore(m(300))).toBe(300);
  });
  it('measureFrame finds glare on a hot-spot and none on a clean card', () => {
    const W = 320, H = 400, q = rect(80, 60, 160, 224);
    const mk = (spot: boolean) => {
      const g = new Uint8Array(W * H).fill(40);
      for (let y = 60; y < 284; y++) for (let x = 80; x < 240; x++) g[y * W + x] = ((x >> 3) + (y >> 3)) % 2 ? 90 : 150;
      if (spot) for (let y = 150; y < 190; y++) for (let x = 140; x < 180; x++) g[y * W + x] = 255;
      return g;
    };
    const clean = measureFrame(mk(false), W, H, q), hot = measureFrame(mk(true), W, H, q);
    expect(clean.hasCard).toBe(true);
    expect(hot.glare).toBeGreaterThan(clean.glare);
    expect(measureFrame(mk(false), W, H, null).hasCard).toBe(false);
  });
});

describe('takePhotoWithTimeout', () => {
  const g = globalThis as any;
  const original = g.ImageCapture;
  afterEach(() => { g.ImageCapture = original; vi.useRealTimers(); });
  const track = { readyState: 'live' } as unknown as MediaStreamTrack;

  it('falls back (null) when takePhoto hangs past the timeout', async () => {
    vi.useFakeTimers();
    g.ImageCapture = class { getPhotoCapabilities() { return Promise.resolve({}); } takePhoto() { return new Promise(() => {}); } };
    const p = takePhotoWithTimeout(track, false, 1500);
    await vi.advanceTimersByTimeAsync(1499);
    let settled = false; void p.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await expect(p).resolves.toBeNull();
  });
  it('falls back when getPhotoCapabilities hangs too', async () => {
    vi.useFakeTimers();
    g.ImageCapture = class { getPhotoCapabilities() { return new Promise(() => {}); } takePhoto() { return Promise.resolve(new Blob(['x'])); } };
    const p = takePhotoWithTimeout(track, false, 1500);
    await vi.advanceTimersByTimeAsync(1600);
    await expect(p).resolves.toBeNull();
  });
  it('returns the still at the sensor max size when it is quick', async () => {
    const calls: any[] = [];
    g.ImageCapture = class {
      getPhotoCapabilities() { return Promise.resolve({ imageWidth: { max: 4000 }, imageHeight: { max: 3000 } }); }
      takePhoto(s: any) { calls.push(s); return Promise.resolve(new Blob(['jpeg'])); }
    };
    const b = await takePhotoWithTimeout(track, false, 1500);
    expect(b).toBeInstanceOf(Blob);
    expect(calls[0]).toMatchObject({ imageWidth: 4000, imageHeight: 3000, fillLightMode: 'off' });
  });
  it('returns null when takePhoto throws, the torch is on, there is no track, or no ImageCapture', async () => {
    g.ImageCapture = class { getPhotoCapabilities() { return Promise.reject(new Error('x')); } takePhoto() { return Promise.reject(new Error('busy')); } };
    expect(await takePhotoWithTimeout(track, false)).toBeNull();
    expect(await takePhotoWithTimeout(track, true)).toBeNull();
    expect(await takePhotoWithTimeout(null, false)).toBeNull();
    g.ImageCapture = undefined;
    expect(await takePhotoWithTimeout(track, false)).toBeNull();
  });
  it('withTimeout passes through fast results', async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
  });
});

describe('openHiResCamera', () => {
  const stream = {} as MediaStream;
  it('asks for 4K first', async () => {
    const gum = vi.fn().mockResolvedValue(stream);
    await expect(openHiResCamera(gum)).resolves.toBe(stream);
    expect(gum).toHaveBeenCalledTimes(1);
    expect((gum.mock.calls[0][0] as any).video.width.ideal).toBe(3840);
  });
  it('steps down the ladder on OverconstrainedError, ending at plain constraints', async () => {
    const over = Object.assign(new Error('over'), { name: 'OverconstrainedError' });
    const gum = vi.fn().mockRejectedValueOnce(over).mockRejectedValueOnce(over).mockRejectedValueOnce(over).mockResolvedValue(stream);
    await expect(openHiResCamera(gum)).resolves.toBe(stream);
    expect(gum).toHaveBeenCalledTimes(4);
    expect(gum.mock.calls[3][0]).toEqual({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    expect(cameraConstraintLadder().at(-1)).toEqual({ video: true, audio: false });
  });
  it('stops straight away on a permission error and keeps its message', async () => {
    const denied = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    const gum = vi.fn().mockRejectedValue(denied);
    await expect(openHiResCamera(gum)).rejects.toThrow('Permission denied');
    expect(gum).toHaveBeenCalledTimes(1);
  });
});
