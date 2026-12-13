/**
 * Mapping between the on-screen viewfinder box and the raw camera frame when the <video> uses
 * object-fit: cover (the frame is scaled to fill the box and the overflow is cropped, centred).
 * Pure, unit tested. Overlays drawn in raw-frame coordinates must use this mapping (or an SVG
 * viewBox with preserveAspectRatio="xMidYMid slice", which is the same transform) or the guide
 * and the captured crop drift apart on phones whose camera aspect differs from the box.
 */
import type { Pt } from './geometry';
import type { Rect } from './capture-frame';

export interface CoverMap { scale: number; offsetX: number; offsetY: number; boxW: number; boxH: number; vidW: number; vidH: number }

export function coverMap(boxW: number, boxH: number, vidW: number, vidH: number): CoverMap {
  const scale = vidW > 0 && vidH > 0 ? Math.max(boxW / vidW, boxH / vidH) : 1;
  return { scale, offsetX: (boxW - vidW * scale) / 2, offsetY: (boxH - vidH * scale) / 2, boxW, boxH, vidW, vidH };
}

/** Box (CSS px) -> raw frame px. */
export function viewToVideo(m: CoverMap, p: Pt): Pt {
  return { x: (p.x - m.offsetX) / m.scale, y: (p.y - m.offsetY) / m.scale };
}

/** Raw frame px -> box (CSS px). */
export function videoToView(m: CoverMap, p: Pt): Pt {
  return { x: p.x * m.scale + m.offsetX, y: p.y * m.scale + m.offsetY };
}

/** The part of the raw frame that is actually visible in the box. */
export function visibleVideoRect(m: CoverMap): Rect {
  const a = viewToVideo(m, { x: 0, y: 0 }), b = viewToVideo(m, { x: m.boxW, y: m.boxH });
  return { x0: Math.max(0, a.x), y0: Math.max(0, a.y), x1: Math.min(m.vidW, b.x), y1: Math.min(m.vidH, b.y) };
}

/** A box rect (e.g. the guide drawn on screen) in raw frame px. */
export function viewRectToVideo(m: CoverMap, r: Rect): Rect {
  const a = viewToVideo(m, { x: r.x0, y: r.y0 }), b = viewToVideo(m, { x: r.x1, y: r.y1 });
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
}
