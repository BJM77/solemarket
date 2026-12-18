/**
 * Pure client-side CV & studio image helpers for List Test:
 * - Perfect Ghost Guide storage & strict 4-corner-inside-ghost gate
 * - 64-bit dHash duplicate card detection
 * - Glare-spot tilt direction hints
 * - Consistent 1200×1680 (5:7) high-res studio output with full-corner border + mild sharpening
 * - 4× corner close-up crops (3× zoom)
 * - Quick centering estimate (~55/45) on rectified card
 * - Phone stand height calculator & printable Benched calibration mat
 */
import { toGray } from '@/lib/autocard/detect';
import { polygonArea, type Quad } from '@/lib/autocard/geometry';
import type { BackdropStyle } from './profiles';

export interface GhostGuide {
  /** Normalized 0..1 rectangle in video coordinates (exact 5:7 card ratio in pixels). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Translucent reference photo captured when locking the ghost guide. */
  ghostDataUrl?: string;
}

const GHOST_STORAGE_KEY = 'benched:list-test:ghost-guide:v1';

export function loadGhostGuide(storage?: Storage | null): GhostGuide | null {
  try {
    const raw = storage?.getItem(GHOST_STORAGE_KEY);
    if (!raw) return null;
    const g = JSON.parse(raw) as Partial<GhostGuide>;
    if (
      typeof g?.x === 'number' &&
      typeof g?.y === 'number' &&
      typeof g?.width === 'number' &&
      typeof g?.height === 'number' &&
      g.width > 0.1 &&
      g.height > 0.1
    ) {
      return { x: g.x, y: g.y, width: g.width, height: g.height, ghostDataUrl: g.ghostDataUrl };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveGhostGuide(storage: Storage | null | undefined, guide: GhostGuide): void {
  try {
    storage?.setItem(GHOST_STORAGE_KEY, JSON.stringify(guide));
  } catch {
    // ignore quota errors if dataUrl is large; retry without dataUrl
    try {
      storage?.setItem(
        GHOST_STORAGE_KEY,
        JSON.stringify({ x: guide.x, y: guide.y, width: guide.width, height: guide.height })
      );
    } catch {
      // ignore
    }
  }
}

export function clearGhostGuide(storage?: Storage | null): void {
  try {
    storage?.removeItem(GHOST_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Build a centered 5:7 GhostGuide rectangle for a given video resolution. */
export function buildCenteredGhostGuide(vw: number, vh: number, fillFrac = 0.72): GhostGuide {
  const aspect = 5 / 7;
  let gh = vh * fillFrac;
  let gw = gh * aspect;
  if (gw > vw * 0.84) {
    gw = vw * 0.84;
    gh = gw / aspect;
  }
  return {
    x: (vw - gw) / 2 / vw,
    y: (vh - gh) / 2 / vh,
    width: gw / vw,
    height: gh / vh,
  };
}

export interface GhostGateResult {
  ok: boolean;
  cornersInside: boolean[]; // [TL, TR, BR, BL]
  reason: string;
}

/**
 * Strict gate: ALL 4 detected corners of the card must lie completely inside the
 * locked Ghost Guide (with a tiny 3% outer tolerance for slight hand tremor), and
 * the card must fill at least 55% of the ghost area so inner artwork patches never pass.
 */
export function checkCardInsideGhost(
  quad: Quad | null,
  ghost: GhostGuide | null,
  vw: number,
  vh: number
): GhostGateResult {
  if (!ghost) {
    return {
      ok: false,
      cornersInside: [false, false, false, false],
      reason: 'Lock your Ghost Guide first using a test card.',
    };
  }
  if (!quad) {
    return {
      ok: false,
      cornersInside: [false, false, false, false],
      reason: 'Place complete card inside the Ghost Guide.',
    };
  }

  const gx0 = ghost.x * vw;
  const gy0 = ghost.y * vh;
  const gw = ghost.width * vw;
  const gh = ghost.height * vh;
  const gx1 = gx0 + gw;
  const gy1 = gy0 + gh;

  // Small 3% outer tolerance so a card aligned right on the dashed line still passes cleanly
  const tolX = gw * 0.03;
  const tolY = gh * 0.03;
  const edgePad = Math.max(4, Math.min(vw, vh) * 0.01);

  const cornersInside = quad.map(
    (p) =>
      p.x >= Math.max(edgePad, gx0 - tolX) &&
      p.x <= Math.min(vw - edgePad, gx1 + tolX) &&
      p.y >= Math.max(edgePad, gy0 - tolY) &&
      p.y <= Math.min(vh - edgePad, gy1 + tolY)
  );

  if (!cornersInside.every(Boolean)) {
    return {
      ok: false,
      cornersInside,
      reason: 'All 4 corners must be inside the Ghost Guide.',
    };
  }

  const cardArea = polygonArea(quad);
  const ghostArea = Math.max(1, gw * gh);
  if (cardArea / ghostArea < 0.52) {
    return {
      ok: false,
      cornersInside,
      reason: 'Card is too small inside the Ghost Guide — align full card to the outline.',
    };
  }

  return {
    ok: true,
    cornersInside,
    reason: 'All 4 corners inside Ghost Guide — Ready!',
  };
}

/** Compute a 64-bit difference hash (16-char hex) from an RGBA buffer for duplicate detection. */
export function computeDHash(rgba: Uint8ClampedArray, w: number, h: number): string {
  const gw = 9;
  const gh = 8;
  const small = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    const sy = Math.min(h - 1, Math.floor((y * h) / gh));
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(w - 1, Math.floor((x * w) / gw));
      const i = (sy * w + sx) * 4;
      small[y * gw + x] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    }
  }
  let hex = '';
  for (let y = 0; y < gh; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) {
      byte = (byte << 1) | (small[y * gw + x] > small[y * gw + x + 1] ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/** Convert normalized glareAt {u, v} (0..1) into an actionable tilt hint. */
export function glareTiltHint(glareAt?: { u: number; v: number } | null): string {
  if (!glareAt) return 'Tilt phone 10° away from overhead light';
  if (glareAt.u < 0.38) return 'Glare on left — tilt phone right 10°';
  if (glareAt.u > 0.62) return 'Glare on right — tilt phone left 10°';
  if (glareAt.v < 0.38) return 'Glare near top — tilt top of phone down 10°';
  if (glareAt.v > 0.62) return 'Glare near bottom — tilt top of phone up 10°';
  return 'Center glare — angle phone 10° off-axis';
}

/**
 * Apply consistent 1000×1400 (5:7) studio backdrop (2mm = ~28px border around card)
 * and optional mild unsharp-mask style sharpening.
 */
export async function renderStudioCard(
  rectifiedRgba: Uint8ClampedArray,
  w: number,
  h: number,
  opts: { backdrop: BackdropStyle; sharpen: boolean }
): Promise<Blob> {
  const outW = 1200;
  const outH = 1680; // High-res 5:7 output with full corner border visibility
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) throw new Error('Canvas 2D unavailable');

  const working = new Uint8ClampedArray(rectifiedRgba);
  if (opts.sharpen) {
    // Mild 3x3 unsharp-style edge boost on luminance while preserving colour
    const copy = new Uint8ClampedArray(working);
    const amount = 0.22;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = (row + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const c = copy[idx + ch];
          const avg =
            (copy[idx - 4 + ch] +
              copy[idx + 4 + ch] +
              copy[idx - w * 4 + ch] +
              copy[idx + w * 4 + ch]) *
            0.25;
          working[idx + ch] = Math.max(0, Math.min(255, Math.round(c + (c - avg) * amount)));
        }
      }
    }
  }

  const imgData = sctx.createImageData(w, h);
  imgData.data.set(working);
  sctx.putImageData(imgData, 0, 0);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (opts.backdrop === 'original') {
    ctx.drawImage(srcCanvas, 0, 0, outW, outH);
  } else {
    ctx.fillStyle = opts.backdrop === 'studio-white' ? '#f8fafc' : '#e2e8f0';
    ctx.fillRect(0, 0, outW, outH);
    const padX = 28; // ~2mm studio border at 1000px width
    const padY = 32;
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(srcCanvas, padX, padY, outW - padX * 2, outH - padY * 2);
    ctx.restore();
  }

  return await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode studio JPEG'))),
      'image/jpeg',
      0.94
    );
  });
}

export interface CornerCrop {
  corner: 'TL' | 'TR' | 'BL' | 'BR';
  blob: Blob;
  previewUrl: string;
}

/** Generate four 3× corner close-up crops (500×500) from the rectified card buffer. */
export async function generateCornerCrops(
  rectifiedRgba: Uint8ClampedArray,
  w: number,
  h: number
): Promise<CornerCrop[]> {
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d');
  if (!sctx) return [];
  const id = sctx.createImageData(w, h);
  id.data.set(rectifiedRgba);
  sctx.putImageData(id, 0, 0);

  const cropW = Math.round(w * 0.28);
  const cropH = Math.round(h * 0.22);
  const specs: { corner: 'TL' | 'TR' | 'BL' | 'BR'; sx: number; sy: number }[] = [
    { corner: 'TL', sx: 0, sy: 0 },
    { corner: 'TR', sx: w - cropW, sy: 0 },
    { corner: 'BL', sx: 0, sy: h - cropH },
    { corner: 'BR', sx: w - cropW, sy: h - cropH },
  ];

  const out: CornerCrop[] = [];
  const dst = document.createElement('canvas');
  dst.width = 480;
  dst.height = 480;
  const dctx = dst.getContext('2d');
  if (!dctx) return [];

  for (const sp of specs) {
    dctx.clearRect(0, 0, 480, 480);
    dctx.drawImage(src, sp.sx, sp.sy, cropW, cropH, 0, 0, 480, 480);
    const blob = await new Promise<Blob | null>((resolve) =>
      dst.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
    );
    if (blob) {
      out.push({ corner: sp.corner, blob, previewUrl: URL.createObjectURL(blob) });
    }
  }
  return out;
}

/** Quick heuristic centering estimate (~55/45) by scanning horizontal/vertical inner-border gradients. */
export function estimateQuickCentering(
  rectifiedRgba: Uint8ClampedArray,
  w: number,
  h: number
): { lr: string; tb: string } | null {
  if (w < 100 || h < 140) return null;
  const g = toGray(rectifiedRgba, w, h);
  const midY = Math.floor(h / 2);
  const midX = Math.floor(w / 2);
  const maxScanX = Math.floor(w * 0.16);
  const maxScanY = Math.floor(h * 0.14);

  const findEdge = (start: number, step: number, limit: number, isHoriz: boolean): number => {
    let bestPos = Math.round(limit * 0.45);
    let bestGrad = 0;
    for (let k = 6; k < limit; k++) {
      const p = start + step * k;
      const prev = p - step * 2;
      const val = isHoriz ? g[midY * w + p] : g[p * w + midX];
      const pval = isHoriz ? g[midY * w + prev] : g[prev * w + midX];
      const grad = Math.abs(val - pval);
      if (grad > bestGrad) {
        bestGrad = grad;
        bestPos = k;
      }
    }
    return bestGrad > 18 ? bestPos : -1;
  };

  const left = findEdge(0, 1, maxScanX, true);
  const right = findEdge(w - 1, -1, maxScanX, true);
  const top = findEdge(0, 1, maxScanY, false);
  const bottom = findEdge(h - 1, -1, maxScanY, false);

  if (left < 0 || right < 0 || top < 0 || bottom < 0) return null;
  const lrLeft = Math.round((left / (left + right)) * 100);
  const tbTop = Math.round((top / (top + bottom)) * 100);
  return {
    lr: `~${lrLeft}/${100 - lrLeft}`,
    tb: `~${tbTop}/${100 - tbTop}`,
  };
}

/** Calculate recommended phone stand height (cm) for 1, 4, or 6 standard 63×88mm cards. */
export function recommendedStandHeightCm(cardCount: 1 | 4 | 6, horizontalFovDeg = 68): number {
  // Target scene width in cm with comfortable 30% breathing room
  const sceneWidthCm = cardCount === 1 ? 10.5 : cardCount === 4 ? 19.5 : 27.5;
  const halfRad = ((horizontalFovDeg / 2) * Math.PI) / 180;
  return Math.round(sceneWidthCm / (2 * Math.tan(halfRad)));
}

/** Open a clean, print-ready A4/Letter Benched neutral-grey calibration mat with 4 corner markers. */
export function openPrintableBenchedMat(): void {
  const win = window.open('', '_blank', 'width=900,height=1100');
  if (!win) return;
  win.document.write(`<!doctype html>
<html>
<head>
  <title>Benched Printable Calibration Mat (5x7 Card Guide)</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #fff; display: flex; flex-direction: column; align-items: center; padding: 12mm; }
    .mat { position: relative; width: 170mm; height: 220mm; background: #d4d4d8; border: 1.5mm solid #18181b; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .marker { position: absolute; width: 12mm; height: 12mm; border: 2.5mm solid #09090b; background: #fff; }
    .tl { top: 8mm; left: 8mm; } .tr { top: 8mm; right: 8mm; }
    .bl { bottom: 8mm; left: 8mm; } .br { bottom: 8mm; right: 8mm; }
    .card-box { width: 63.5mm; height: 88.9mm; border: 0.7mm dashed #27272a; display: flex; align-items: center; justify-content: center; text-align: center; font-size: 10pt; font-weight: 700; color: #27272a; }
    .label { position: absolute; bottom: 8mm; font-size: 9pt; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #18181b; }
    .no-print { margin-bottom: 12px; }
    @media print { .no-print { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="no-print">
    <button onclick="window.print()" style="padding:10px 18px;font-weight:700;cursor:pointer;border-radius:8px;border:none;background:#18181b;color:#fff;">Print / Save as PDF (100% Actual Size)</button>
  </div>
  <div class="mat">
    <div class="marker tl"></div>
    <div class="marker tr"></div>
    <div class="marker bl"></div>
    <div class="marker br"></div>
    <div class="card-box">STANDARD CARD<br/>63.5 × 88.9 mm<br/>(5 : 7)</div>
    <div class="label">BENCHED.AU · NEUTRAL 18% GREY CALIBRATION MAT</div>
  </div>
</body>
</html>`);
  win.document.close();
}
