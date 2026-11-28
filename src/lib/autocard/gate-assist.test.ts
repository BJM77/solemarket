import { describe, it, expect } from 'vitest';
import type { Detection } from './detect';
import type { Quad } from './geometry';
import { analyseFrame } from './frame-analysis';
import { ASSIST, CaptureGate, DEFAULT_GATE, assistConfig, gateConfigFor } from './gate';

const W = 320, H = 427, step = 100;
const card = (cx = W / 2, cy = H / 2, s = 2.6): Quad => [{ x: cx - 31.5 * s, y: cy - 44 * s }, { x: cx + 31.5 * s, y: cy - 44 * s }, { x: cx + 31.5 * s, y: cy + 44 * s }, { x: cx - 31.5 * s, y: cy + 44 * s }];
const det = (q: Quad | null, extra: Partial<Detection> = {}): Detection => ({ quad: q, fill: q ? (63 * 88 * 2.6 * 2.6) / (W * H) : 0, backgroundCoverage: q ? 0.5 : 1, bgLuma: 240, width: W, height: H, surround: 1, ...extra });
const glare = (g: number) => ({ glare: g, edgeGlare: 0, clippedShare: g, meanLuma: 140, medianLuma: 140 });

/** Feed the same detection for `ms`; returns the time of the first ok (or null) and the last state. */
function run(g: CaptureGate, d: (t: number) => Detection, ms: number, sharp = 500, light?: (t: number) => any, t0 = 0) {
  let okAt: number | null = null, last: any = null;
  for (let t = t0; t <= t0 + ms; t += step) { last = g.update(d(t), sharp, t, light?.(t)); if (last.ok) { okAt = t; break; } }
  return { okAt, last };
}

describe('assist config', () => {
  it('only relaxes soft checks, and never tightens anything', () => {
    for (const s of ['none', 'soft', 'hard'] as const) {
      const base = gateConfigFor(s), a = assistConfig(base);
      expect(a.minSurround).toBeLessThanOrEqual(base.minSurround);
      expect(a.maxPerspectiveDeg).toBeGreaterThanOrEqual(base.maxPerspectiveDeg);
      expect(a.maxGlare).toBeGreaterThanOrEqual(base.maxGlare);
      expect(a.minSharpness).toBeLessThanOrEqual(base.minSharpness);
      expect(a.aspectTolerance).toBeGreaterThanOrEqual(base.aspectTolerance);
      expect(a.stableMs).toBeLessThanOrEqual(base.stableMs);
    }
  });
});

describe('CaptureGate assist mode', () => {
  it('a perfect card still locks on the strict path, without assist', () => {
    const g = new CaptureGate();
    const { okAt, last } = run(g, () => det(card()), 3000);
    expect(okAt).not.toBeNull();
    expect(okAt!).toBeLessThan(ASSIST.afterMs);
    expect(last.assisted).toBeUndefined();
  });

  it('textured bench top (surround fails) fires once assist kicks in, instead of never', () => {
    const strict = run(new CaptureGate(), () => det(card(), { surround: 0.3 }), ASSIST.afterMs - step);
    expect(strict.okAt).toBeNull();
    expect(strict.last).toMatchObject({ ok: false, reason: 'surround' });
    const g = new CaptureGate();
    const { okAt, last } = run(g, () => det(card(), { surround: 0.3 }), 6000);
    expect(okAt).not.toBeNull();
    expect(okAt!).toBeGreaterThanOrEqual(ASSIST.afterMs);
    expect(okAt!).toBeLessThanOrEqual(ASSIST.afterMs + ASSIST.stableMs + 2 * step);
    expect(last).toMatchObject({ ok: true, assisted: true });
  });

  it('shiny card (glare above the strict limit) fires in assist mode', () => {
    const g = new CaptureGate();
    expect(g.update(det(card()), 500, 0, glare(DEFAULT_GATE.maxGlare * 3))).toMatchObject({ reason: 'glare' });
    const { okAt } = run(g, () => det(card()), 6000, 500, () => glare(DEFAULT_GATE.maxGlare * 3), step);
    expect(okAt).not.toBeNull();
  });

  it('a slightly tilted phone (5-6 deg) fires in assist mode', () => {
    // Trapezoid: top edge narrower than the bottom.
    const q = card(); const k = 4;
    const tilted: Quad = [{ x: q[0].x + k, y: q[0].y }, { x: q[1].x - k, y: q[1].y }, q[2], q[3]];
    const strict = new CaptureGate().update(det(tilted), 500, 0);
    expect(strict.ok).toBe(false);
    const { okAt } = run(new CaptureGate(), () => det(tilted), 6000);
    expect(okAt).not.toBeNull();
  });

  it('never fires for a clipped card or with no card, however long', () => {
    expect(run(new CaptureGate(), () => det(card(), { clipped: true }), 10_000).okAt).toBeNull();
    expect(run(new CaptureGate(), () => det(null), 10_000).okAt).toBeNull();
  });

  it('losing the card for longer than dropMs restarts the assist clock', () => {
    const g = new CaptureGate();
    let t = 0;
    for (; t < ASSIST.afterMs - 500; t += step) g.update(det(card(), { surround: 0.3 }), 500, t);
    for (const end = t + ASSIST.dropMs + 2 * step; t <= end; t += step) g.update(det(null), 500, t);
    expect(g.isAssisted).toBe(false);
    const st = g.update(det(card(), { surround: 0.3 }), 500, t);
    expect(st).toMatchObject({ ok: false, reason: 'surround' });
  });

  it('a brief dropout does not restart the assist clock', () => {
    const g = new CaptureGate();
    const { okAt } = run(g, (t) => det(t === 1200 ? null : card(), { surround: 0.3 }), 6000);
    expect(okAt).not.toBeNull();
    expect(okAt!).toBeLessThanOrEqual(ASSIST.afterMs + ASSIST.stableMs + 3 * step);
  });

  it('forceAssist relaxes straight away; reset keeps assist, resetAll clears it', () => {
    const g = new CaptureGate();
    g.forceAssist();
    const { okAt } = run(g, () => det(card(), { surround: 0.3 }), 2000);
    expect(okAt).not.toBeNull();
    expect(okAt!).toBeLessThan(ASSIST.afterMs);
    g.reset();
    expect(g.isAssisted).toBe(true);
    g.resetAll();
    expect(g.isAssisted).toBe(false);
  });

  it('progress only grows while holding, and the hold message says Hold steady', () => {
    const g = new CaptureGate(); let last = 0;
    for (let t = 0; t < 1000; t += step) {
      const st = g.update(det(card()), 500, t);
      if (st.ok) break;
      expect(st.progress).toBeGreaterThanOrEqual(last); last = st.progress;
      if (t > 0) expect(st.message).toBe('Hold steady — capturing when sharp');
    }
  });
});

/** Card on a speckled stone bench top, like a real kitchen counter (not a plain mat). */
function speckledFrame(seed = 7): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const q = card();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let v: number;
    if (x >= q[0].x && x < q[1].x && y >= q[0].y && y < q[2].y) {
      const inner = x > q[0].x + 10 && x < q[1].x - 10 && y > q[0].y + 10 && y < q[2].y - 10;
      v = inner ? ((Math.floor(x / 12) + Math.floor(y / 16)) % 2 ? 70 : 150) : 40; // dark border, busy art
    } else {
      v = rnd() < 0.18 ? 150 : 225; // pale stone with grey specks next to the card edges
    }
    px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
  }
  return px;
}

describe('end to end on a speckled background', () => {
  it('the real detector finds the card, strict gates refuse it, assist captures it', () => {
    const frame = speckledFrame();
    const a = analyseFrame(frame, W, H, 'auto', 'none');
    expect(a.d.quad).not.toBeNull();
    const g = new CaptureGate(gateConfigFor('none'));
    let okAt: number | null = null, before: any = null;
    for (let t = 0; t <= 6000; t += step) {
      const st = g.update(a.d, a.sharp, t, a.light);
      if (t === ASSIST.afterMs - step) before = st;
      if (st.ok) { okAt = t; break; }
    }
    expect(before?.ok).toBe(false);
    expect(okAt).not.toBeNull();
  });
});
