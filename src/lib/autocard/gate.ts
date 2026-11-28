import { CARD_ASPECT, perspectiveDeg, quadAspect, quadDelta, type Quad } from './geometry';
import type { Lighting } from './lighting';
import type { Detection } from './detect';
import { shapeCheck } from './validate';
import { DEFAULT_GUIDANCE, guidanceMetrics } from './guidance';
import { EDGE_GLARE_THRESHOLD, GLARE_THRESHOLD, type Sleeve } from './sleeve';
import { glareMessage, MSG, qualityScore, type QualityReport } from './quality';

/**
 * Lock tunables (one place). "Enter" thresholds must pass to start the hold countdown;
 * once tracking, looser "stay" thresholds apply, and short failures are absorbed by a
 * grace period: the countdown pauses (keeps its progress) instead of restarting.
 */
export const LOCK = {
  /** Hold time before the burst fires (was 500 ms). */
  stableMs: 1100,
  /** Bad frames (missed detection, jitter, one gate failing) tolerated for this long before reset. */
  graceMs: 500,
  /** Corner jitter, fraction of frame diagonal: enter / stay. */
  jitterEnter: 0.012,
  jitterStay: 0.022,
  /** Phone tilt (deg between opposite edges): enter / stay. */
  tiltEnter: 3.5,
  tiltStay: 5,
  /** Extra centring slack once tracking, fraction of frame width/height. */
  centreStayExtra: 0.04,
  /** Longest frame gap credited to the countdown (tab hidden / slow frame). */
  maxStepMs: 250,
  /** Whole-frame motion (MotionMeter, ~1 per pixel of shift at 320 px): enter / stay. */
  motionEnter: 5,
  motionStay: 7,
  /** Consecutive fully passing frames (no grace frames) needed before the burst fires. */
  minStableFrames: 5,
} as const;

/**
 * Assist mode. Real phones often never meet every strict gate at once (speckled bench tops
 * fail the plain-surround check, shiny chrome cards fail glare, a hand-held phone wobbles
 * a few degrees). Once a whole, unclipped card has been in view for `afterMs`, the soft
 * checks relax so auto capture still fires instead of forcing the manual button. The hard
 * checks (a card is found, nothing cut off, sensible size) never relax.
 */
export const ASSIST = {
  /** Card continuously in view this long before the soft checks relax. */
  afterMs: 2500,
  /** Short dropouts of the card (missed detection) tolerated without restarting the clock. */
  dropMs: 600,
  /** Hold time once assisted (the burst still picks the sharpest frame). */
  stableMs: 800,
} as const;

/** Relaxed copy of a gate config for assist mode. */
export function assistConfig(cfg: GateConfig): GateConfig {
  return {
    ...cfg,
    aspectTolerance: Math.max(cfg.aspectTolerance, 0.06),
    minFill: Math.min(cfg.minFill, 0.15),
    maxFill: Math.max(cfg.maxFill, 0.92),
    minBackground: Math.min(cfg.minBackground, 0.04),
    maxBackground: Math.max(cfg.maxBackground, 0.88),
    stableMs: Math.min(cfg.stableMs, ASSIST.stableMs),
    maxJitterFrac: Math.max(cfg.maxJitterFrac, 0.02),
    minSharpness: Math.min(cfg.minSharpness, 25),
    maxPerspectiveDeg: Math.max(cfg.maxPerspectiveDeg, 8),
    maxGlare: Math.max(cfg.maxGlare, 0.04),
    maxEdgeGlare: Math.max(cfg.maxEdgeGlare, 0.05),
    minLuma: Math.min(cfg.minLuma, 30),
    minSurround: Math.min(cfg.minSurround, 0.25),
    maxCentreOffset: cfg.maxCentreOffset + 0.1,
    maxMotion: Math.max(cfg.maxMotion, 10),
    minStableFrames: Math.min(cfg.minStableFrames, 4),
    cornerCheck: false,
  };
}

export interface GateConfig {
  aspectTolerance: number;   // |aspect - 0.716| allowed
  minFill: number;           // quad area / frame area
  maxFill: number;
  minBackground: number;     // share of frame that must be plain background
  maxBackground: number;
  stableMs: number;
  maxJitterFrac: number;     // corner movement allowed, fraction of frame diagonal
  minSharpness: number;      // Laplacian variance
  maxPerspectiveDeg: number; // max angle between opposite edges (phone tilt)
  maxGlare: number;          // share of card pixels in the largest clustered clipped-highlight blob
  maxEdgeGlare: number;      // same, inside the card's edge band (sleeve reflections over edges/corners)
  minLuma: number;           // mean card luma below this = too dark
  minSurround: number;       // outside-edge bands must match background this often
  maxCentreOffset: number;   // card centre offset from frame centre, fraction of frame width/height
  maxMotion: number;         // whole-frame motion between analysed frames (MotionMeter)
  minStableFrames: number;   // consecutive passing frames before capture
  cornerCheck: boolean;      // refuse while one corner is clearly softer than the card
}

export const DEFAULT_GATE: GateConfig = {
  aspectTolerance: 0.03,
  minFill: 0.25,
  maxFill: 0.85,
  minBackground: 0.12,
  maxBackground: 0.75,
  stableMs: LOCK.stableMs,
  maxJitterFrac: LOCK.jitterEnter,
  minSharpness: 60,
  maxPerspectiveDeg: LOCK.tiltEnter,
  maxGlare: GLARE_THRESHOLD.none,
  maxEdgeGlare: EDGE_GLARE_THRESHOLD.none,
  minLuma: 45,
  minSurround: 0.7,
  // Same threshold that lights the on-screen move arrow, so the arrow and the gate agree.
  maxCentreOffset: DEFAULT_GUIDANCE.moveOn,
  maxMotion: LOCK.motionEnter,
  minStableFrames: LOCK.minStableFrames,
  cornerCheck: true,
};

/** Per-frame extras from the analysis worker. */
export interface FrameExtras { motion?: number; cornerBlurry?: boolean }

/** Per-sleeve gate settings. Soft: slightly looser outer edge, stricter edge glare. */
export function gateConfigFor(sleeve: Sleeve): GateConfig {
  const base = { ...DEFAULT_GATE, maxGlare: GLARE_THRESHOLD[sleeve], maxEdgeGlare: EDGE_GLARE_THRESHOLD[sleeve] };
  if (sleeve === 'soft') return { ...base, aspectTolerance: 0.04, minSurround: 0.6 };
  return base;
}

/** Start of every glare instruction (the rest says where the reflection is). */
export const GLARE_MESSAGE = 'Tilt slightly to remove glare';

export type GateState =
  | { ok: false; reason: 'no_card' | 'not_portrait' | 'aspect' | 'too_small' | 'too_close' | 'background' | 'unstable' | 'blurry' | 'tilted' | 'glare' | 'low_light' | 'clipped' | 'shape' | 'surround' | 'off_centre' | 'sleeve'; message: string; progress: number; assisted?: boolean; quality?: QualityReport }
  | { ok: true; message: string; progress: 1; assisted?: boolean; quality?: QualityReport };

/**
 * Stateful gate: feed one detection per analysed frame; returns guidance and whether
 * all criteria have held for `stableMs`.
 */
export class CaptureGate {
  private held = 0;                 // ms of good frames accumulated toward stableMs
  private goodFrames = 0;           // consecutive fully passing frames (grace frames reset it)
  private lastT: number | null = null;
  private last: Quad | null = null; // last quad compared for jitter
  private badSince: number | null = null;
  private tracking = false;
  /** Last good quad while tracking (lets the UI keep the frame up through a missed detection). */
  heldQuad: Quad | null = null;
  private seenSince: number | null = null; // whole card continuously in view since
  private lostAt: number | null = null;
  private assistForced = false;
  constructor(private cfg: GateConfig = DEFAULT_GATE, private lock: typeof LOCK = LOCK, private assist: typeof ASSIST = ASSIST) {}

  /** Restart the hold countdown (keeps the assist clock: same card still in view). */
  reset() { this.held = 0; this.goodFrames = 0; this.lastT = null; this.last = null; this.badSince = null; this.tracking = false; this.heldQuad = null; }

  /** Full reset for a new side / new card: also restarts the assist clock. */
  resetAll() { this.reset(); this.seenSince = null; this.lostAt = null; this.assistForced = false; }

  /** Switch sleeve settings without losing the instance (resets the hold timer). */
  setConfig(cfg: GateConfig) { this.cfg = cfg; this.resetAll(); }

  /** Go straight to assist mode (e.g. after a strict full-resolution re-check rejected a shot). */
  forceAssist() { this.assistForced = true; this.reset(); }

  get isTracking() { return this.tracking; }

  /** True once the soft checks have relaxed for this card. */
  get isAssisted() { return this.assistForced || (this.seenSince !== null && this.lastT !== null && this.lastT - this.seenSince >= this.assist.afterMs); }

  private trackPresence(d: Detection, now: number) {
    if (d.quad && !d.clipped) {
      this.seenSince ??= now;
      this.lostAt = null;
    } else if (this.seenSince !== null) {
      this.lostAt ??= now;
      if (now - this.lostAt > this.assist.dropMs) { this.seenSince = null; this.lostAt = null; this.assistForced = false; }
    }
  }

  update(d: Detection, sharpness: number, now: number, light?: Lighting, extras: FrameExtras = {}): GateState {
    this.trackPresence(d, now);
    const r = this.step(d, sharpness, now, light, extras);
    const cfg = this.isAssisted ? assistConfig(this.cfg) : this.cfg;
    const gm = d.quad ? guidanceMetrics(d.quad, d.width, d.height) : null;
    const quality = qualityScore({
      quad: d.quad, width: d.width, height: d.height, clipped: d.clipped,
      sharp: sharpness, minSharp: cfg.minSharpness, cornerBlurry: cfg.cornerCheck && extras.cornerBlurry,
      fill: d.fill, minFill: cfg.minFill, maxFill: cfg.maxFill,
      centreOffset: gm ? Math.max(Math.abs(gm.dx), Math.abs(gm.dy)) : undefined, maxCentreOffset: cfg.maxCentreOffset,
      glare: light?.glare, edgeGlare: light?.edgeGlare, glareAt: light?.glareAt, maxGlare: cfg.maxGlare, maxEdgeGlare: cfg.maxEdgeGlare,
      meanLuma: light?.meanLuma, minLuma: cfg.minLuma,
      motion: extras.motion, maxMotion: cfg.maxMotion,
      stableFrames: r.ok ? cfg.minStableFrames : this.goodFrames, minStableFrames: cfg.minStableFrames,
    });
    return { ...r, quality, ...(this.isAssisted ? { assisted: true } : {}) };
  }

  private step(d: Detection, sharpness: number, now: number, light: Lighting | undefined, extras: FrameExtras): GateState {
    const assisted = this.isAssistedAt(now);
    const cfg = assisted ? assistConfig(this.cfg) : this.cfg;
    const verdict = this.check(d, sharpness, light, cfg, assisted, extras);
    const dt = this.lastT === null ? 0 : Math.max(0, Math.min(this.lock.maxStepMs, now - this.lastT));
    this.lastT = now;
    // Both the hold time and the run of still frames must be met; the bar shows the slower one.
    // The bar follows the hold time; a brief blip pauses it (grace) but the run of still
    // frames restarts, so once the time is up the bar waits just short of full for that run.
    const progress = () => {
      const p = Math.min(1, this.held / cfg.stableMs);
      return p >= 1 && this.goodFrames < cfg.minStableFrames ? 0.97 : p;
    };
    if (verdict) {
      this.goodFrames = 0;
      // Grace: while tracking, a brief failure pauses the countdown instead of resetting it.
      if (this.tracking) {
        this.badSince ??= now;
        if (now - this.badSince < this.lock.graceMs) {
          if (d.quad && verdict.reason !== 'unstable') this.last = d.quad;
          return { ok: false, reason: 'unstable', message: verdict.reason === 'glare' || verdict.reason === 'blurry' ? verdict.message : MSG.steady, progress: progress() };
        }
      }
      const keepLast = d.quad;
      this.reset();
      this.last = keepLast;
      return { ok: false, reason: verdict.reason as any, message: verdict.message, progress: 0 };
    }
    this.badSince = null;
    this.last = d.quad;
    this.heldQuad = d.quad;
    if (!this.tracking) { this.tracking = true; this.held = 0; this.goodFrames = 0; }
    else this.held += dt;
    this.goodFrames++;
    if (this.held >= cfg.stableMs && this.goodFrames >= cfg.minStableFrames) return { ok: true, message: 'Captured', progress: 1 };
    return { ok: false, reason: 'unstable', message: MSG.steady, progress: progress() };
  }

  private isAssistedAt(now: number) { return this.assistForced || (this.seenSince !== null && now - this.seenSince >= this.assist.afterMs); }

  /** Per-frame checks; enter thresholds before tracking, looser stay thresholds after. Null = pass. */
  private check(d: Detection, sharpness: number, light: Lighting | undefined, cfg: GateConfig, assisted: boolean, extras: FrameExtras = {}): { reason: string; message: string } | null {
    const fail = (reason: string, message: string) => ({ reason, message });
    const t = this.tracking;
    const maxTilt = t ? Math.max(cfg.maxPerspectiveDeg, this.lock.tiltStay) : cfg.maxPerspectiveDeg;
    const maxJitter = t ? Math.max(cfg.maxJitterFrac, this.lock.jitterStay) : cfg.maxJitterFrac;
    const maxOff = cfg.maxCentreOffset + (t ? this.lock.centreStayExtra : 0);
    if (d.backgroundCoverage < cfg.minBackground) return fail('background', 'Use a plain white or black background');
    if (!d.quad && d.nested === 'inconsistent') return fail('sleeve', "Can't see the card's edge inside the holder. Centre the card in the sleeve and use a dark background");
    if (!d.quad) return fail(d.fill === 0 && d.backgroundCoverage > 0.9 ? 'no_card' : 'not_portrait', d.backgroundCoverage > 0.9 ? 'Place a card in the frame' : 'Hold the card upright (portrait)');
    if (d.clipped) return fail('clipped', 'Move back so the whole card is visible');
    if (perspectiveDeg(d.quad) > maxTilt) return fail('tilted', 'Level your phone over the card');
    const aspect = quadAspect(d.quad);
    if (Math.abs(aspect - CARD_ASPECT) > cfg.aspectTolerance) return fail('aspect', 'Hold the phone flat above the card');
    const shape = shapeCheck(d.quad, assisted ? { maxAngleDev: 12, maxOppositeRatio: 0.12, aspectTol: cfg.aspectTolerance } : { maxAngleDev: 8, maxOppositeRatio: 0.06, aspectTol: cfg.aspectTolerance });
    if (shape) return fail('shape', 'Hold the phone flat and square above the card');
    if (d.surround !== undefined && d.surround < cfg.minSurround) return fail('surround', 'Move back so the whole card is visible on the background');
    if (d.fill < cfg.minFill) return fail('too_small', 'Move closer');
    if (d.fill > cfg.maxFill) return fail('too_close', 'Move back a little');
    if (d.backgroundCoverage > cfg.maxBackground) return fail('background', 'Move closer');
    const gm = guidanceMetrics(d.quad, d.width, d.height);
    if (Math.max(Math.abs(gm.dx), Math.abs(gm.dy)) > maxOff) return fail('off_centre', 'Centre the card in the frame');
    if (light && light.meanLuma < cfg.minLuma) return fail('low_light', 'Need more light');
    if (light && light.glare > cfg.maxGlare) return fail('glare', glareMessage(light.glareAt));
    if (light && (light.edgeGlare ?? 0) > cfg.maxEdgeGlare) return fail('glare', glareMessage(light.glareAt, true));
    const diag = Math.hypot(d.width, d.height);
    if (this.last && quadDelta(this.last, d.quad) > maxJitter * diag) { this.last = d.quad; return fail('unstable', MSG.steady); }
    // Whole frame must be still too (catches the phone drifting while the card outline is smoothed).
    const maxMotion = t ? Math.max(cfg.maxMotion, this.lock.motionStay) : cfg.maxMotion;
    if (extras.motion !== undefined && Number.isFinite(extras.motion) && extras.motion > maxMotion) return fail('unstable', MSG.steady);
    if (sharpness < cfg.minSharpness) return fail('blurry', MSG.steady);
    if (cfg.cornerCheck && extras.cornerBlurry) return fail('blurry', MSG.steady);
    return null;
  }
}
