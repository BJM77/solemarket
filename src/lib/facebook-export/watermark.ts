/**
 * Browser-only: draws the benched.au logo onto a listing photo and returns a JPEG.
 * Photos are read through /api/listings/image-proxy because Firebase Storage
 * doesn't send CORS headers for benched.au, which would taint the canvas.
 */
import { EXPORT_MAX_EDGE, fitWithin, watermarkLayout } from './helpers';

export const LOGO_SRC = '/benchedlogo.png';
export const JPEG_QUALITY = 0.92;

export function proxiedImageUrl(src: string): string {
  return '/api/listings/image-proxy?url=' + encodeURIComponent(src);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image failed to load'));
    img.src = src;
  });
}

let logoPromise: Promise<HTMLImageElement> | null = null;
export function loadLogo(): Promise<HTMLImageElement> {
  if (!logoPromise) {
    logoPromise = loadImage(LOGO_SRC).catch((e) => {
      logoPromise = null;
      throw e;
    });
  }
  return logoPromise;
}

type Drawable = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decodePhoto(blob: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') {
    try {
      // Honours the photo's EXIF rotation so phone photos aren't sideways.
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export async function watermarkPhoto(srcUrl: string): Promise<Blob> {
  const [logo, res] = await Promise.all([loadLogo(), fetch(proxiedImageUrl(srcUrl))]);
  if (!res.ok) throw new Error('Photo could not be fetched (' + res.status + ')');
  const photo = await decodePhoto(await res.blob());
  try {
    const { width, height } = fitWithin(photo.width, photo.height, EXPORT_MAX_EDGE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(photo.source, 0, 0, width, height);
    const { logo: l, backing, radius } = watermarkLayout(width, height, logo.naturalWidth, logo.naturalHeight);
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, backing.x, backing.y, backing.w, backing.h, radius);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(logo, l.x, l.y, l.w, l.h);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('JPEG export failed'))), 'image/jpeg', JPEG_QUALITY),
    );
  } finally {
    photo.close();
  }
}
