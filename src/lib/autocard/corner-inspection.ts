import { toCanvasSafeUrl } from './centering';

/**
 * Pure TypeScript / Canvas 4-corner loupe cropper and inspection state helpers.
 * Zero AI guesswork: auto-crops the four corners for human visual inspection
 * and records deterministic user ticks.
 */

export type CornerId = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

export type CornerIssue = 'whitening' | 'rounding' | 'fraying' | 'ding';

export interface CornerRecord {
  status: 'uninspected' | 'clean' | 'issue';
  issues: CornerIssue[];
  /** True only if the seller actually opened the Focus Loupe zoom on this corner. */
  zoomed?: boolean;
}

export type CornerInspectionState = Record<CornerId, CornerRecord>;

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CornerMeta {
  id: CornerId;
  shortLabel: string;
  label: string;
  tip: string;
}

export const CORNERS: CornerMeta[] = [
  {
    id: 'topLeft',
    shortLabel: 'TL',
    label: 'Top Left',
    tip: 'Check the outer tip for white paper showing through dark ink or slight rounding.',
  },
  {
    id: 'topRight',
    shortLabel: 'TR',
    label: 'Top Right',
    tip: 'Look closely along the right-hand foil edge for micro-fraying or soft tips.',
  },
  {
    id: 'bottomLeft',
    shortLabel: 'BL',
    label: 'Bottom Left',
    tip: 'Bottom corners take the most sleeve insertion wear — check for tiny dings.',
  },
  {
    id: 'bottomRight',
    shortLabel: 'BR',
    label: 'Bottom Right',
    tip: 'Check for corner lift, layering, or white speckling at the apex.',
  },
];

export const CORNER_ISSUE_LABELS: Record<CornerIssue, string> = {
  whitening: 'Whitening',
  rounding: 'Rounding',
  fraying: 'Fraying',
  ding: 'Ding / Crease',
};

export function createInitialCornerState(): CornerInspectionState {
  return {
    topLeft: { status: 'uninspected', issues: [] },
    topRight: { status: 'uninspected', issues: [] },
    bottomLeft: { status: 'uninspected', issues: [] },
    bottomRight: { status: 'uninspected', issues: [] },
  };
}

/**
 * Compute square pixel crop rectangles for all four corners of a card image.
 * `cropFraction` defaults to 0.24 (24% of the card's shorter dimension).
 */
export function getCornerCropRects(
  width: number,
  height: number,
  cropFraction = 0.24
): Record<CornerId, CropRect> {
  const clamped = Math.max(0.12, Math.min(0.45, cropFraction));
  const size = Math.max(16, Math.round(Math.min(width, height) * clamped));
  const w = Math.min(size, width);
  const h = Math.min(size, height);

  return {
    topLeft: { x: 0, y: 0, width: w, height: h },
    topRight: { x: Math.max(0, width - w), y: 0, width: w, height: h },
    bottomLeft: { x: 0, y: Math.max(0, height - h), width: w, height: h },
    bottomRight: { x: Math.max(0, width - w), y: Math.max(0, height - h), width: w, height: h },
  };
}

export interface CornerInspectionSummary {
  inspectedCount: number;
  cleanCount: number;
  issueCount: number;
  summaryLine: string;
  listingNote: string;
}

/**
 * Summarize user-confirmed corner inspection ticks into a transparent,
 * seller-ready summary line and copyable listing note.
 */
export function summarizeCornerInspection(state: CornerInspectionState): CornerInspectionSummary {
  let inspectedCount = 0;
  let cleanCount = 0;
  let issueCount = 0;
  let zoomedCleanCount = 0;
  const issueParts: string[] = [];

  for (const meta of CORNERS) {
    const rec = state[meta.id];
    if (rec.status === 'clean') {
      inspectedCount++;
      cleanCount++;
      if (rec.zoomed) zoomedCleanCount++;
    } else if (rec.status === 'issue') {
      inspectedCount++;
      issueCount++;
      const labels =
        rec.issues.length > 0
          ? rec.issues.map((i) => CORNER_ISSUE_LABELS[i].toLowerCase()).join(', ')
          : 'wear noted';
      issueParts.push(`${meta.shortLabel}: ${labels}`);
    }
  }

  if (inspectedCount === 0) {
    return {
      inspectedCount: 0,
      cleanCount: 0,
      issueCount: 0,
      summaryLine: '0/4 corners inspected',
      listingNote: '',
    };
  }

  if (issueCount === 0) {
    const allZoomed = zoomedCleanCount === inspectedCount;
    const summaryLine = allZoomed
      ? `${inspectedCount}/4 corners zoomed & clean`
      : `${inspectedCount}/4 corners marked clean`;
    const listingNote =
      inspectedCount === 4
        ? allZoomed
          ? 'Seller self-inspection: All 4 corners zoomed & checked clean (no visible whitening, rounding, or dings).'
          : 'Seller note: All 4 corners marked clean (not individually zoomed).'
        : allZoomed
        ? `Seller self-inspection: ${inspectedCount}/4 corners zoomed & checked clean.`
        : `Seller note: ${inspectedCount}/4 corners marked clean (not individually zoomed).`;
    return { inspectedCount, cleanCount, issueCount, summaryLine, listingNote };
  }

  const summaryLine = `${inspectedCount}/4 corners inspected · ${issueParts.join(' · ')}`;
  const listingNote = `Seller self-inspection (${inspectedCount}/4 checked): ${issueParts.join('; ')}.`;

  return { inspectedCount, cleanCount, issueCount, summaryLine, listingNote };
}

/**
 * Browser helper: load an image URL and return zoomed JPEG data URLs for all 4 corners.
 */
export async function extractCornerCropsFromUrl(
  imageUrl: string,
  cropFraction = 0.24
): Promise<Record<CornerId, string>> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load card image for corner crops.'));
    img.src = toCanvasSafeUrl(imageUrl);
  });

  const rects = getCornerCropRects(img.naturalWidth, img.naturalHeight, cropFraction);
  const outSize = 320;
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const result = {} as Record<CornerId, string>;

  for (const meta of CORNERS) {
    const r = rects[meta.id];
    ctx.clearRect(0, 0, outSize, outSize);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, outSize, outSize);
    result[meta.id] = canvas.toDataURL('image/jpeg', 0.92);
  }

  return result;
}
