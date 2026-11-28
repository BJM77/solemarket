/**
 * Original master stills: the untouched full-resolution capture of each side, kept next to
 * the straightened listing image so a card can be re-cropped or re-processed later.
 * Pure planning only (paths, limits); the upload itself lives in lib/firebase/storage.
 */

/** Same 20 MB ceiling as storage.rules for products/{uid}/**. */
export const ORIGINAL_MAX_BYTES = 20 * 1024 * 1024;
/** Give a still that is still encoding this long before uploading without it. */
export const ORIGINAL_WAIT_MS = 15_000;

export type OriginalSide = 'front' | 'back';
export interface OriginalUpload { side: OriginalSide; path: string; blob: Blob }

/**
 * Storage paths for the originals. They sit under the seller's own products/{uid}/ folder,
 * which storage.rules already lets the signed-in owner write (image/*, under 20 MB), so no
 * rule change or migration is needed. Missing, empty, non-image or oversized stills are skipped.
 */
export function planCaptureOriginals(uid: string, stills: Partial<Record<OriginalSide, Blob | null>>, now = Date.now()): OriginalUpload[] {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid) return [];
  const out: OriginalUpload[] = [];
  for (const side of ['front', 'back'] as const) {
    const blob = stills[side];
    if (!blob || !blob.size || blob.size >= ORIGINAL_MAX_BYTES || !(blob.type || 'image/jpeg').startsWith('image/')) continue;
    out.push({ side, path: `products/${safeUid}/originals/${now}-${side}.jpg`, blob });
  }
  return out;
}

/** Resolve a still promise, or null if it fails or takes longer than `ms`. */
export function settleWithin<T>(p: Promise<T> | undefined | null, ms = ORIGINAL_WAIT_MS): Promise<T | null> {
  if (!p) return Promise.resolve(null);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}
