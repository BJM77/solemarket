/**
 * Straighten the detected card out of the full-resolution still. Pure (no DOM), unit tested.
 */
import { dist, orderCorners, type Quad } from './geometry';
import { MAX_UNIT } from './hires-capture';
import { warpQuad } from './warp';
import { CARD_BLEED_MM, CARD_H_MM, CARD_W_MM } from './capture-frame';

/**
 * Margin kept around the card in the listing image, in mm per side, so buyers see the full card
 * and its edges: an 89 x 65 mm card is saved as a 93 x 69 mm capture (+2 mm on every edge).
 */
export const CARD_BORDER_MM = CARD_BLEED_MM;
/** Card size, mm (Ben's cards: 65 x 89). */
export { CARD_W_MM, CARD_H_MM };
/** Output cap: 1950 x 2670 for the card itself. */
export const MAX_OUT_W = MAX_UNIT * CARD_W_MM;
export const MAX_OUT_H = MAX_UNIT * CARD_H_MM;

export interface Rectified {
  px: Uint8ClampedArray;
  ow: number;
  oh: number;
  /** The card corners in the source, ordered TL, TR, BR, BL. */
  quad: Quad;
  /** Where the card itself sits inside the output (the rest is the border). */
  cardRect: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Output size for a card quad with `borderMm` of margin each side: `unit` px per mm, where
 * unit is the card's own pixel scale (never upscaled), capped so the padded image still fits
 * MAX_OUT_W x MAX_OUT_H. Integer units keep the card exactly 65:89 and the border the same
 * width in mm on all four sides.
 */
export function paddedOutputSize(quad: Quad, borderMm = CARD_BORDER_MM): { ow: number; oh: number; unit: number; pad: number } {
  const hPx = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
  const wPx = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2;
  const wMm = CARD_W_MM + 2 * borderMm, hMm = CARD_H_MM + 2 * borderMm;
  const cap = Math.floor(Math.min(MAX_OUT_W / wMm, MAX_OUT_H / hMm));
  const native = Math.floor(Math.min(hPx / CARD_H_MM, wPx / CARD_W_MM));
  const unit = Math.max(1, Math.min(cap, Number.isFinite(native) ? native : 1));
  return { ow: unit * wMm, oh: unit * hMm, unit, pad: unit * borderMm };
}

/**
 * Perspective-warp (homography) the card quad from the full-res still into an upright image
 * at the card's own pixel size, with CARD_BORDER_MM of the surroundings kept on every side.
 * Never upscaled, capped at 1890 x 2640 overall (the listing upload then makes its 1600 px web
 * copy). The corners are re-ordered rotation-robustly first, so a card turned on the bench
 * still comes out upright. `quad` is whatever the pipeline settled on (in hard-sleeve mode
 * that is already the inner card, so the border shows the holder around it). Border pixels
 * that would fall outside the photo repeat the photo's edge instead of turning to garbage.
 */
export function rectifyCard(src: Uint8ClampedArray, sw: number, sh: number, quad: Quad, borderMm = CARD_BORDER_MM): Rectified {
  const q = orderCorners(quad);
  if (!q) throw new Error('Card corners are degenerate');
  const { ow, oh, unit, pad } = paddedOutputSize(q, borderMm);
  const cardRect = { x0: pad, y0: pad, x1: pad + unit * CARD_W_MM, y1: pad + unit * CARD_H_MM };
  return { px: warpQuad(src, sw, sh, q, ow, oh, undefined, cardRect), ow, oh, quad: q, cardRect };
}
