/**
 * Pure TypeScript 2x2 ("4-Up") bulk card photo splitter.
 * Slices a single full-res photo of up to 4 cards arranged in a 2x2 grid
 * into 4 individual 5:7 card JPEGs ready for the existing createCardDraft pipeline.
 */

export type SlotIndex = 0 | 1 | 2 | 3;

export interface SlotCropRect {
  slot: SlotIndex;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const SLOT_LABELS = ['Top Left (1)', 'Top Right (2)', 'Bottom Left (3)', 'Bottom Right (4)'] as const;

/**
 * Compute 4 non-overlapping 5:7 crop rectangles arranged in a 2x2 grid
 * centered inside an image of size (width x height), with a small outer margin
 * and inner gutter so adjacent card edges don't bleed into each other.
 */
export function getFourUpCropRects(width: number, height: number): SlotCropRect[] {
  const outerMarginX = Math.round(width * 0.03);
  const outerMarginY = Math.round(height * 0.03);
  const gutterX = Math.round(width * 0.02);
  const gutterY = Math.round(height * 0.02);

  const cellW = Math.max(10, Math.floor((width - outerMarginX * 2 - gutterX) / 2));
  const cellH = Math.max(10, Math.floor((height - outerMarginY * 2 - gutterY) / 2));

  // Fit a 5:7 card aspect inside each cell
  const targetAspect = 5 / 7;
  let cardW = cellW;
  let cardH = Math.round(cardW / targetAspect);
  if (cardH > cellH) {
    cardH = cellH;
    cardW = Math.round(cardH * targetAspect);
  }

  const padX = Math.floor((cellW - cardW) / 2);
  const padY = Math.floor((cellH - cardH) / 2);

  const origins: [number, number][] = [
    [outerMarginX + padX, outerMarginY + padY],
    [outerMarginX + cellW + gutterX + padX, outerMarginY + padY],
    [outerMarginX + padX, outerMarginY + cellH + gutterY + padY],
    [outerMarginX + cellW + gutterX + padX, outerMarginY + cellH + gutterY + padY],
  ];

  return origins.map(([x, y], idx) => ({
    slot: idx as SlotIndex,
    label: SLOT_LABELS[idx],
    x,
    y,
    width: cardW,
    height: cardH,
  }));
}

/**
 * Swap left/right pairs (0<->1, 2<->3) when a seller flips the entire 2x2 sheet
 * like a page rather than flipping each card individually in place.
 */
export function mirrorFourUpSlots<T>(slots: [T, T, T, T]): [T, T, T, T] {
  return [slots[1], slots[0], slots[3], slots[2]];
}

export interface SlicedCardImage {
  slot: SlotIndex;
  label: string;
  blob: Blob;
  previewUrl: string;
}

/**
 * Browser helper: slice a full-res 2x2 photo into 4 individual 1000x1400 JPEG Blobs.
 */
export async function splitFourUpPhoto(sourceUrl: string): Promise<SlicedCardImage[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load 4-up photo.'));
    img.src = sourceUrl;
  });

  const rects = getFourUpCropRects(img.naturalWidth, img.naturalHeight);
  const outW = 1000;
  const outH = 1400;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const results: SlicedCardImage[] = [];
  for (const r of rects) {
    ctx.clearRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, outW, outH);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode sliced card image.'))),
        'image/jpeg',
        0.9
      );
    });
    results.push({
      slot: r.slot,
      label: r.label,
      blob,
      previewUrl: URL.createObjectURL(blob),
    });
  }

  return results;
}
