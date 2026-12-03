import { describe, expect, it } from 'vitest';
import { armCaption, CaptureArming, DEFAULT_SETTLE_MS, loadCaptureSettings, parseCaptureSettings, REMOVAL_FALLBACK_MS, REMOVAL_MS, saveCaptureSettings } from './arming';

describe('CaptureArming', () => {
  it('armed from the start in auto mode', () => {
    expect(new CaptureArming().update(0, true)).toEqual({ armed: true });
  });
  it('after the front: waits the settle time (flip the card), then arms', () => {
    const a = new CaptureArming(2000);
    a.afterCapture(1000, false);
    const s = a.update(1500, true);
    expect(s).toMatchObject({ armed: false, reason: 'settling', next: 'back', remainingMs: 1500 });
    expect(armCaption(s)).toBe('Flip the card over. Next shot in 1.5 s');
    expect(a.update(2999, true).armed).toBe(false);
    expect(a.update(3000, true).armed).toBe(true);
  });
  it('after a whole card: the card has to leave the guide before the next front', () => {
    const a = new CaptureArming(1000);
    a.afterCapture(0, true);
    expect(a.update(1500, true)).toMatchObject({ armed: false, reason: 'remove' }); // same card still there
    expect(a.update(1600, false).armed).toBe(false);
    expect(a.update(1600 + REMOVAL_MS - 1, false).armed).toBe(false);
    expect(a.update(1600 + REMOVAL_MS, false).armed).toBe(true);
    expect(a.update(1700 + REMOVAL_MS, true).armed).toBe(true); // next card placed
  });
  it('a brief dropout does not count as removed', () => {
    const a = new CaptureArming(0);
    a.afterCapture(0, true);
    a.update(100, false); a.update(200, true);
    expect(a.update(300 + REMOVAL_MS, true).armed).toBe(false);
  });
  it('if the card is never lifted, it re-arms after the fallback time', () => {
    const a = new CaptureArming(1000);
    a.afterCapture(0, true);
    expect(a.update(REMOVAL_FALLBACK_MS - 1, true).armed).toBe(false);
    expect(a.update(REMOVAL_FALLBACK_MS, true).armed).toBe(true);
  });
  it('pause holds everything, resume continues; manual mode never auto-fires', () => {
    const a = new CaptureArming();
    a.paused = true;
    expect(a.update(0, true)).toEqual({ armed: false, reason: 'paused' });
    expect(armCaption(a.update(0, true))).toMatch(/paused/i);
    a.paused = false;
    expect(a.update(0, true).armed).toBe(true);
    a.mode = 'manual';
    expect(a.update(10_000, true)).toEqual({ armed: false, reason: 'manual' });
    expect(armCaption(a.update(10_000, true))).toBeNull();
  });
  it('0 s setting: front -> back arms immediately (old behaviour)', () => {
    const a = new CaptureArming(0);
    a.afterCapture(0, false);
    expect(a.update(0, true).armed).toBe(true);
  });
});

describe('capture settings', () => {
  it('defaults, parsing and round trip', () => {
    expect(parseCaptureSettings(null)).toEqual({ mode: 'auto', settleMs: DEFAULT_SETTLE_MS });
    expect(parseCaptureSettings('{bad')).toEqual({ mode: 'auto', settleMs: DEFAULT_SETTLE_MS });
    expect(parseCaptureSettings('{"mode":"manual","settleMs":3000}')).toEqual({ mode: 'manual', settleMs: 3000 });
    expect(parseCaptureSettings('{"mode":"x","settleMs":42}')).toEqual({ mode: 'auto', settleMs: DEFAULT_SETTLE_MS });
    const m = new Map<string, string>();
    const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    saveCaptureSettings(st, { mode: 'manual', settleMs: 1500 });
    expect(loadCaptureSettings(st)).toEqual({ mode: 'manual', settleMs: 1500 });
    expect(loadCaptureSettings(null)).toEqual({ mode: 'auto', settleMs: DEFAULT_SETTLE_MS });
  });
});
