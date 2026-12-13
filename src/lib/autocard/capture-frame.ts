/**
 * Capture frame around a trading card. Pure (no DOM), unit tested.
 *
 * Ben's cards measure 89 mm x 65 mm. Every capture keeps a 2 mm bleed past the card on every
 * edge, so the saved photo covers 93 mm x 69 mm and the whole card (edges and corners) always
 * shows, even when the detected corners land a fraction inside the real edge.
 */
import { applyH, dist, homography, type Pt, type Quad } from './geometry';

/** Card size, mm (portrait: width x height). */
export const CARD_W_MM = 65;
export const CARD_H_MM = 89;
/** Bleed kept past the card on every edge, mm. */
export const CARD_BLEED_MM = 2;
/** Whole captured area, mm: 69 x 93. */
export const CAPTURE_W_MM = CARD_W_MM + 2 * CARD_BLEED_MM;
export const CAPTURE_H_MM = CARD_H_MM + 2 * CARD_BLEED_MM;
/** Width / height of the captured area (portrait). */
export const CAPTURE_ASPECT = CAPTURE_W_MM / CAPTURE_H_MM;

export type Orientation = 'portrait' | 'landscape';
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Scale from the card to the capture area along x and y (69/65 across, 93/89 down in portrait). */
export function bleedScale(orientation: Orientation = 'portrait', bleedMm = CARD_BLEED_MM): { sx: number; sy: number } {
  const across = (CARD_W_MM + 2 * bleedMm) / CARD_W_MM, down = (CARD_H_MM + 2 * bleedMm) / CARD_H_MM;
  return orientation === 'portrait' ? { sx: across, sy: down } : { sx: down, sy: across };
}

export function clampRect(r: Rect, w: number, h: number): Rect {
  const c = (v: number, hi: number) => Math.min(Math.max(v, 0), hi);
  return { x0: c(Math.min(r.x0, r.x1), w), y0: c(Math.min(r.y0, r.y1), h), x1: c(Math.max(r.x0, r.x1), w), y1: c(Math.max(r.y0, r.y1), h) };
}

/**
 * Grow an axis-aligned card rect (89 x 65 mm card) to the 93 x 69 mm capture area, about its
 * centre, then clamp to the frame so it never asks for pixels outside the image.
 */
export function expandRect(r: Rect, frameW: number, frameH: number, orientation?: Orientation, bleedMm = CARD_BLEED_MM): Rect {
  const w = Math.abs(r.x1 - r.x0), h = Math.abs(r.y1 - r.y0);
  const o = orientation ?? (w <= h ? 'portrait' : 'landscape');
  const { sx, sy } = bleedScale(o, bleedMm);
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  return clampRect({ x0: cx - (w * sx) / 2, y0: cy - (h * sy) / 2, x1: cx + (w * sx) / 2, y1: cy + (h * sy) / 2 }, frameW, frameH);
}

export function quadOrientation(q: Quad): Orientation {
  const across = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, down = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  return across <= down ? 'portrait' : 'landscape';
}

/**
 * Grow a detected card quad (TL, TR, BR, BL) outward by the bleed through the card's own
 * perspective (homography from the 65 x 89 mm card to the quad), so the margin is 2 mm on every
 * edge even when the phone is tilted. With a frame size the corners are clamped to the image.
 */
export function expandQuad(q: Quad, opts: { frameW?: number; frameH?: number; bleedMm?: number } = {}): Quad {
  const b = opts.bleedMm ?? CARD_BLEED_MM;
  const portrait = quadOrientation(q) === 'portrait';
  const W = portrait ? CARD_W_MM : CARD_H_MM, H = portrait ? CARD_H_MM : CARD_W_MM;
  const Hm = homography([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], q);
  const out = [{ x: -b, y: -b }, { x: W + b, y: -b }, { x: W + b, y: H + b }, { x: -b, y: H + b }].map((p) => applyH(Hm, p));
  if (out.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return q.map((p) => ({ ...p })) as Quad;
  const { frameW, frameH } = opts;
  if (frameW === undefined || frameH === undefined) return out as Quad;
  return out.map((p: Pt) => ({ x: Math.min(Math.max(p.x, 0), frameW), y: Math.min(Math.max(p.y, 0), frameH) })) as Quad;
}

/** True when the full 93 x 69 mm capture area of this card lies inside the frame. */
export function bleedFitsFrame(q: Quad, w: number, h: number): boolean {
  return expandQuad(q).every((p) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h);
}
