/**
 * Steady corner lock for the live viewfinder. Pure, unit tested.
 *
 * The detector runs ~10 times a second and on real phones misses a frame now and then or
 * nudges a corner by a few pixels. Drawing that raw result made the outline flash on and off
 * and jump around. CornerLock sits between the detector and the screen:
 *   - only card-shaped quads (65:89 / 63:88 aspect) count as a hit;
 *   - corners are EMA-smoothed (stronger smoothing once locked);
 *   - it locks after a short run of consistent hits and only lets go after several misses in
 *     a row (hysteresis), so a 1-2 frame blip never resets the lock or flickers the UI;
 *   - once locked, a sudden jump elsewhere is treated as a miss rather than snapping the lock.
 */
import { CARD_ASPECT, dist, quadAspect, type Quad } from './geometry';
import { CARD_H_MM, CARD_W_MM } from './capture-frame';
import type { GateState } from './gate';

export type LockPhase = 'searching' | 'acquiring' | 'locked';

export interface CornerLockConfig {
  /** consecutive consistent hits before the lock engages */
  acquireHits: number;
  /** consecutive misses tolerated before the lock is dropped */
  releaseMisses: number;
  /** EMA weight of the new detection while acquiring / once locked */
  alpha: number;
  lockedAlpha: number;
  /** corner move (fraction of frame diagonal) still counted as the same card */
  maxJumpFrac: number;
  /** corner move (fraction of frame diagonal) counted as holding still */
  stillFrac: number;
  /** allowed distance of the quad aspect from the card aspect range */
  aspectTol: number;
}

export const DEFAULT_CORNER_LOCK: CornerLockConfig = {
  acquireHits: 4, releaseMisses: 6, alpha: 0.45, lockedAlpha: 0.2, maxJumpFrac: 0.08, stillFrac: 0.02, aspectTol: 0.06,
};

export interface CornerLockState {
  phase: LockPhase;
  /** smoothed card corners (held through short misses), null while searching */
  quad: Quad | null;
  hits: number;
  misses: number;
  /** consecutive frames the locked corners have held still */
  stableFrames: number;
}

const ASPECT_LO = Math.min(CARD_ASPECT, CARD_W_MM / CARD_H_MM);
const ASPECT_HI = Math.max(CARD_ASPECT, CARD_W_MM / CARD_H_MM);

/** True when the quad has a trading-card aspect (portrait), within tolerance. */
export function isCardShaped(q: Quad, tol = DEFAULT_CORNER_LOCK.aspectTol): boolean {
  const a = quadAspect(q);
  return Number.isFinite(a) && a >= ASPECT_LO - tol && a <= ASPECT_HI + tol;
}

export class CornerLock {
  private q: Quad | null = null;
  private hits = 0;
  private misses = 0;
  private stable = 0;
  private locked = false;
  constructor(private cfg: CornerLockConfig = DEFAULT_CORNER_LOCK) {}

  reset() { this.q = null; this.hits = 0; this.misses = 0; this.stable = 0; this.locked = false; }

  get state(): CornerLockState {
    return { phase: this.locked ? 'locked' : this.q ? 'acquiring' : 'searching', quad: this.q, hits: this.hits, misses: this.misses, stableFrames: this.stable };
  }

  private miss(): CornerLockState {
    this.misses++;
    if (this.misses > this.cfg.releaseMisses || (!this.locked && this.misses > 2)) this.reset();
    return this.state;
  }

  update(raw: Quad | null, w: number, h: number): CornerLockState {
    if (!raw || !isCardShaped(raw, this.cfg.aspectTol)) return this.miss();
    const diag = Math.hypot(w, h) || 1;
    const p = this.q;
    if (!p) { this.q = raw.map((c) => ({ ...c })) as Quad; this.hits = 1; this.misses = 0; this.stable = 0; return this.state; }
    const jump = Math.max(...raw.map((c, i) => dist(c, p[i]))) / diag;
    if (jump > this.cfg.maxJumpFrac) {
      // Locked: a far-away detection is a blip until the old card is clearly gone.
      if (this.locked) return this.miss();
      this.q = raw.map((c) => ({ ...c })) as Quad; this.hits = 1; this.misses = 0; this.stable = 0;
      return this.state;
    }
    const a = this.locked ? this.cfg.lockedAlpha : this.cfg.alpha;
    this.q = raw.map((c, i) => ({ x: p[i].x + a * (c.x - p[i].x), y: p[i].y + a * (c.y - p[i].y) })) as Quad;
    this.hits++;
    this.misses = 0;
    if (!this.locked && this.hits >= this.cfg.acquireHits) this.locked = true;
    this.stable = this.locked && jump <= this.cfg.stillFrac ? this.stable + 1 : 0;
    return this.state;
  }
}

/** Gate failures that only mean "not quite perfect yet"; a steady corner lock may still shoot. */
const SOFT_REASONS = new Set(['unstable', 'surround', 'off_centre', 'background']);

export interface AutoCaptureConfig { lockedFrames: number; maxMotion: number }
/** ~1 s of locked, still corners at 10 fps. */
export const DEFAULT_AUTO_CAPTURE: AutoCaptureConfig = { lockedFrames: 10, maxMotion: 7 };

/**
 * Fire the auto shot when the strict gate passes, or when the corners have been locked and
 * still for long enough and the gate only reports soft issues (never blur, glare, cut off,
 * too small/close, tilt or shape). The burst still picks the sharpest frame.
 */
export function shouldAutoCapture(
  i: { gate: GateState | null; lock: CornerLockState; armed: boolean; motion?: number },
  cfg: AutoCaptureConfig = DEFAULT_AUTO_CAPTURE,
): boolean {
  if (!i.armed || !i.gate) return false;
  if (i.gate.ok) return true;
  if (i.lock.phase !== 'locked' || !i.lock.quad || i.lock.stableFrames < cfg.lockedFrames) return false;
  if (i.motion !== undefined && Number.isFinite(i.motion) && i.motion > cfg.maxMotion) return false;
  if (i.gate.reason === 'unstable' && /glare/i.test(i.gate.message)) return false;
  return SOFT_REASONS.has(i.gate.reason);
}
