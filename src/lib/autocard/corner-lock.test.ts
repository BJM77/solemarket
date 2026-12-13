import { describe, it, expect } from 'vitest';
import type { Quad } from './geometry';
import type { GateState } from './gate';
import { CornerLock, DEFAULT_AUTO_CAPTURE, DEFAULT_CORNER_LOCK, isCardShaped, shouldAutoCapture } from './corner-lock';

const W = 320, H = 427;
const card = (cx = W / 2, cy = H / 2, s = 3): Quad => [{ x: cx - 32.5 * s, y: cy - 44.5 * s }, { x: cx + 32.5 * s, y: cy - 44.5 * s }, { x: cx + 32.5 * s, y: cy + 44.5 * s }, { x: cx - 32.5 * s, y: cy + 44.5 * s }];
const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const jitter = (q: Quad, r: () => number, px = 2): Quad => q.map((p) => ({ x: p.x + (r() - 0.5) * 2 * px, y: p.y + (r() - 0.5) * 2 * px })) as Quad;
const unstable = (message = 'Hold steady'): GateState => ({ ok: false, reason: 'unstable', message, progress: 0.5 });

describe('CornerLock', () => {
  it('accepts 65:89 and 63:88 card shapes, rejects squares and landscape blobs', () => {
    expect(isCardShaped(card())).toBe(true);
    const std: Quad = [{ x: 0, y: 0 }, { x: 63, y: 0 }, { x: 63, y: 88 }, { x: 0, y: 88 }];
    expect(isCardShaped(std)).toBe(true);
    expect(isCardShaped([{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 80 }, { x: 0, y: 80 }])).toBe(false);
  });
  it('searching -> acquiring -> locked after a short run of consistent hits', () => {
    const l = new CornerLock();
    expect(l.state.phase).toBe('searching');
    const phases = Array.from({ length: DEFAULT_CORNER_LOCK.acquireHits }, () => l.update(card(), W, H).phase);
    expect(phases.slice(0, -1).every((p) => p === 'acquiring')).toBe(true);
    expect(phases.at(-1)).toBe('locked');
  });
  it('1-2 missed frames never reset the lock or blank the outline', () => {
    const l = new CornerLock(); const r = lcg(5);
    for (let i = 0; i < 8; i++) l.update(jitter(card(), r), W, H);
    for (let k = 0; k < 3; k++) {
      const a = l.update(null, W, H); const b = l.update(null, W, H);
      expect(a.phase).toBe('locked'); expect(b.phase).toBe('locked');
      expect(b.quad).not.toBeNull();
      expect(l.update(jitter(card(), r), W, H).phase).toBe('locked');
    }
  });
  it('lets go only after several misses in a row', () => {
    const l = new CornerLock();
    for (let i = 0; i < 6; i++) l.update(card(), W, H);
    for (let i = 0; i < DEFAULT_CORNER_LOCK.releaseMisses; i++) expect(l.update(null, W, H).phase).toBe('locked');
    expect(l.update(null, W, H).phase).toBe('searching');
  });
  it('smooths detector jitter: the shown corners move far less than the raw ones', () => {
    const l = new CornerLock(); const r = lcg(11); const truth = card();
    let rawErr = 0, shownErr = 0, prev: Quad | null = null, shownStep = 0, rawStep = 0, prevRaw: Quad | null = null;
    for (let i = 0; i < 60; i++) {
      const raw = jitter(truth, r, 3);
      const s = l.update(raw, W, H).quad!;
      if (i > 10) {
        rawErr += Math.abs(raw[0].x - truth[0].x); shownErr += Math.abs(s[0].x - truth[0].x);
        if (prev && prevRaw) { shownStep += Math.abs(s[0].x - prev[0].x); rawStep += Math.abs(raw[0].x - prevRaw[0].x); }
      }
      prev = s; prevRaw = raw;
    }
    expect(shownErr).toBeLessThan(rawErr * 0.7);
    expect(shownStep).toBeLessThan(rawStep * 0.4);
  });
  it('a one-frame jump elsewhere while locked is ignored (no flash to a wrong quad)', () => {
    const l = new CornerLock();
    for (let i = 0; i < 6; i++) l.update(card(), W, H);
    const s = l.update(card(60, 80, 1.5), W, H);
    expect(s.phase).toBe('locked');
    expect(s.quad![0].x).toBeCloseTo(card()[0].x, 3);
  });
  it('rejects non-card shapes as misses', () => {
    const l = new CornerLock();
    const sq: Quad = [{ x: 50, y: 50 }, { x: 250, y: 50 }, { x: 250, y: 250 }, { x: 50, y: 250 }];
    for (let i = 0; i < 10; i++) expect(l.update(sq, W, H).phase).toBe('searching');
  });
});

describe('shouldAutoCapture', () => {
  const lockedFor = (frames: number) => { const l = new CornerLock(); for (let i = 0; i < DEFAULT_CORNER_LOCK.acquireHits + frames; i++) l.update(card(), W, H); return l.state; };
  it('fires when the strict gate passes', () => {
    expect(shouldAutoCapture({ gate: { ok: true, message: 'Captured', progress: 1 }, lock: lockedFor(0), armed: true })).toBe(true);
  });
  it('never fires when not armed (paused, settling, manual mode)', () => {
    expect(shouldAutoCapture({ gate: { ok: true, message: 'Captured', progress: 1 }, lock: lockedFor(20), armed: false })).toBe(false);
  });
  it('confirmed, still corners fire a clean shot through soft gate issues', () => {
    const lock = lockedFor(DEFAULT_AUTO_CAPTURE.lockedFrames);
    expect(lock.stableFrames).toBeGreaterThanOrEqual(DEFAULT_AUTO_CAPTURE.lockedFrames);
    expect(shouldAutoCapture({ gate: unstable(), lock, armed: true, motion: 1 })).toBe(true);
    expect(shouldAutoCapture({ gate: { ok: false, reason: 'surround', message: 'x', progress: 0 }, lock, armed: true })).toBe(true);
  });
  it('waits for the lock to settle, and never shoots blurry, glary, cut-off or moving cards', () => {
    expect(shouldAutoCapture({ gate: unstable(), lock: lockedFor(2), armed: true })).toBe(false);
    const lock = lockedFor(15);
    for (const reason of ['blurry', 'glare', 'clipped', 'too_small', 'too_close', 'tilted', 'shape'] as const)
      expect(shouldAutoCapture({ gate: { ok: false, reason, message: 'x', progress: 0 }, lock, armed: true })).toBe(false);
    expect(shouldAutoCapture({ gate: unstable('Tilt slightly to remove glare (top)'), lock, armed: true })).toBe(false);
    expect(shouldAutoCapture({ gate: unstable(), lock, armed: true, motion: 20 })).toBe(false);
  });
  it('a transient miss keeps the stable count (no restart), a move restarts it', () => {
    const l = new CornerLock();
    for (let i = 0; i < 14; i++) l.update(card(), W, H);
    const before = l.state.stableFrames;
    l.update(null, W, H);
    expect(l.update(card(), W, H).stableFrames).toBe(before + 1);
    expect(l.update(card(W / 2 + 15, H / 2), W, H).stableFrames).toBe(0);
  });
});
