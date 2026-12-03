/**
 * Autofast pacing: a pause between shots, a Pause/Resume switch, and Auto vs Manual mode.
 * Pure (no DOM), unit tested. The component asks `update()` every analysed frame and only
 * lets the capture gate count toward a shot while it says `armed`.
 */

export type CaptureMode = 'auto' | 'manual';

/** Pause after each shot before the next auto capture can start (ms). */
export const SETTLE_OPTIONS_MS = [0, 1000, 1500, 2000, 3000, 5000] as const;
export const DEFAULT_SETTLE_MS = 2000;
/** After a full card (front + back) the card must leave the guide this long before the next front. */
export const REMOVAL_MS = 400;
/** ...or, if it never leaves (seller swaps cards inside the frame), this long after the shot. */
export const REMOVAL_FALLBACK_MS = 5000;

export interface CaptureSettings { mode: CaptureMode; settleMs: number }
export const DEFAULT_CAPTURE_SETTINGS: CaptureSettings = { mode: 'auto', settleMs: DEFAULT_SETTLE_MS };
export const CAPTURE_SETTINGS_KEY = 'autocard.capture.v1';

export function parseCaptureSettings(raw: string | null | undefined): CaptureSettings {
  try {
    const o = raw ? JSON.parse(raw) : {};
    const mode: CaptureMode = o?.mode === 'manual' ? 'manual' : 'auto';
    const settleMs = (SETTLE_OPTIONS_MS as readonly number[]).includes(o?.settleMs) ? o.settleMs : DEFAULT_SETTLE_MS;
    return { mode, settleMs };
  } catch { return { ...DEFAULT_CAPTURE_SETTINGS }; }
}
export function loadCaptureSettings(storage: Pick<Storage, 'getItem'> | null | undefined): CaptureSettings {
  try { return parseCaptureSettings(storage?.getItem(CAPTURE_SETTINGS_KEY)); } catch { return { ...DEFAULT_CAPTURE_SETTINGS }; }
}
export function saveCaptureSettings(storage: Pick<Storage, 'setItem'> | null | undefined, s: CaptureSettings): void {
  try { storage?.setItem(CAPTURE_SETTINGS_KEY, JSON.stringify(s)); } catch { /* private mode / quota */ }
}

export type ArmState =
  | { armed: true }
  | { armed: false; reason: 'paused' | 'manual' }
  | { armed: false; reason: 'settling'; remainingMs: number; next: 'back' | 'front' }
  | { armed: false; reason: 'remove'; remainingMs: number };

/** Caption for the viewfinder while auto capture is held back (null when armed). */
export function armCaption(s: ArmState): string | null {
  if (s.armed) return null;
  if (s.reason === 'paused') return 'Auto capture paused. Tap Resume when ready.';
  if (s.reason === 'manual') return null;
  if (s.reason === 'remove') return 'Card saved ✓ Take it away and place the next card.';
  if (s.reason !== 'settling') return null;
  const secs = (Math.ceil(s.remainingMs / 100) / 10).toFixed(1);
  return s.next === 'back' ? `Flip the card over. Next shot in ${secs} s` : `Next shot in ${secs} s`;
}

/** Stable key so the UI only re-renders when the caption would change (0.1 s steps). */
export function armKey(s: ArmState): string {
  if (s.armed) return 'armed';
  if (s.reason === 'settling') return `settling:${s.next}:${Math.ceil(s.remainingMs / 100)}`;
  return s.reason;
}

export class CaptureArming {
  paused = false;
  private settleUntil = 0;
  private next: 'back' | 'front' = 'front';
  private needRemoval = false;
  private removalUntil = 0;
  private goneSince: number | null = null;
  constructor(public settleMs = DEFAULT_SETTLE_MS, public mode: CaptureMode = 'auto') {}

  /** Call right after a shot was saved. `completedPair`: that was the back (a whole card is done). */
  afterCapture(now: number, completedPair: boolean) {
    this.settleUntil = now + this.settleMs;
    this.next = completedPair ? 'front' : 'back';
    this.needRemoval = completedPair;
    this.removalUntil = now + Math.max(this.settleMs, REMOVAL_FALLBACK_MS);
    this.goneSince = null;
  }

  /** Forget any pending pause (retake, discard, new card started by hand). */
  reset() { this.settleUntil = 0; this.needRemoval = false; this.goneSince = null; }

  update(now: number, hasCard: boolean): ArmState {
    if (this.mode === 'manual') return { armed: false, reason: 'manual' };
    if (this.paused) return { armed: false, reason: 'paused' };
    if (this.needRemoval) {
      if (!hasCard) { this.goneSince ??= now; if (now - this.goneSince >= REMOVAL_MS) this.needRemoval = false; }
      else this.goneSince = null;
      if (this.needRemoval && now >= this.removalUntil) this.needRemoval = false;
      if (this.needRemoval) return { armed: false, reason: 'remove', remainingMs: Math.max(0, this.removalUntil - now) };
    }
    if (now < this.settleUntil) return { armed: false, reason: 'settling', remainingMs: this.settleUntil - now, next: this.next };
    return { armed: true };
  }
}
