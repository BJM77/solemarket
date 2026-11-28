/**
 * Straighten the detected card out of the full-resolution still. Pure (no DOM), unit tested.
 */
import { orderCorners, type Quad } from './geometry';
import { MAX_UNIT, nativeOutputSize } from './hires-capture';
import { warpQuad } from './warp';

export interface Rectified { px: Uint8ClampedArray; ow: number; oh: number; quad: Quad }

/**
 * Perspective-warp (homography) the card quad from the full-res still into an upright 63:88
 * image at the card's own pixel size: never upscaled, capped at MAX_UNIT (1890 x 2640, well
 * inside the 20 MB upload limit; the listing upload then makes its 1600 px web copy from it).
 * The corners are re-ordered rotation-robustly first, so a card turned on the bench still
 * comes out upright with its top edge at the top. `quad` is whatever the pipeline settled on
 * (in hard-sleeve mode that is already the inner card, not the plastic).
 */
export function rectifyCard(src: Uint8ClampedArray, sw: number, sh: number, quad: Quad, maxUnit = MAX_UNIT): Rectified {
  const q = orderCorners(quad);
  if (!q) throw new Error('Card corners are degenerate');
  const { ow, oh } = nativeOutputSize(q, maxUnit);
  return { px: warpQuad(src, sw, sh, q, ow, oh), ow, oh, quad: q };
}
