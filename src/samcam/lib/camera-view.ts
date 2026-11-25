/**
 * SamCam capture helpers: opening the rear camera, and mapping the on-screen card frame
 * (drawn over an object-cover <video>) back to video pixels so the photo matches the frame.
 * Pure / DOM-free apart from the default getUserMedia, so they are unit-testable.
 */

/** Errors that will not improve with looser constraints: stop and report them. */
const FATAL = new Set(['NotAllowedError', 'SecurityError', 'NotFoundError', 'AbortError']);

/**
 * Constraint sets tried in order. Every step before the last keeps facingMode 'environment'
 * so a multi-camera Android stays on the rear colour camera; `video: true` (any camera) is
 * only the very last resort.
 */
export function rearCameraLadder(primary: MediaTrackConstraints): MediaStreamConstraints[] {
  return [
    { video: primary, audio: false },
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ];
}

export async function openRearCamera(
  primary: MediaTrackConstraints,
  getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream> = (c) => navigator.mediaDevices.getUserMedia(c),
): Promise<MediaStream> {
  let lastErr: unknown;
  for (const c of rearCameraLadder(primary)) {
    try {
      return await getUserMedia(c);
    } catch (e) {
      lastErr = e;
      if (FATAL.has((e as DOMException)?.name)) break;
    }
  }
  if (lastErr && (lastErr as Error).message) throw lastErr;
  throw new Error('Camera unavailable');
}

export interface Rect { x: number; y: number; w: number; h: number }
export interface SourceRect { sx: number; sy: number; sw: number; sh: number }

/**
 * Map a rectangle in an element showing a video with `object-fit: cover` (element size
 * viewW x viewH, rect relative to the element's top-left) to video pixel coordinates.
 * The result is clamped inside the video and, when `aspect` (w/h) is given, shrunk around
 * its centre to that exact aspect. Returns null when sizes are unknown.
 */
export function coverRectToVideo(videoW: number, videoH: number, viewW: number, viewH: number, r: Rect, aspect?: number): SourceRect | null {
  if (!(videoW > 0 && videoH > 0 && viewW > 0 && viewH > 0 && r.w > 0 && r.h > 0)) return null;
  const scale = Math.max(viewW / videoW, viewH / videoH);
  const offX = (viewW - videoW * scale) / 2, offY = (viewH - videoH * scale) / 2;
  let x0 = (r.x - offX) / scale, y0 = (r.y - offY) / scale;
  let x1 = (r.x + r.w - offX) / scale, y1 = (r.y + r.h - offY) / scale;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(videoW, x1); y1 = Math.min(videoH, y1);
  let w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return null;
  if (aspect && aspect > 0) {
    const cx = x0 + w / 2, cy = y0 + h / 2;
    if (w / h > aspect) w = h * aspect; else h = w / aspect;
    x0 = cx - w / 2; y0 = cy - h / 2;
  }
  return { sx: Math.round(x0), sy: Math.round(y0), sw: Math.round(w), sh: Math.round(h) };
}

/** Routes that render as a full-screen scanner, without the site header, footer and bottom nav. */
export function isFullScreenScanner(segments: readonly string[]): boolean {
  return segments[0] === 'samcam' && segments[1] === 'capture';
}
