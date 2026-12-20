import 'server-only';

import { isAllowedStorageImageUrl } from '@/lib/facebook-export/helpers';

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME = /^image\/(jpeg|png|webp|gif|avif)/i;

/**
 * Safely fetches an image URL (strictly restricted to Benched's own Firebase Storage
 * bucket) or validates a data:image/* URI, and returns a base64 data URI.
 * Blocks SSRF, redirects, oversized files, and SVG/HTML payloads.
 */
export async function safeImageToDataUri(urlOrBase64: string): Promise<string> {
  if (!urlOrBase64 || typeof urlOrBase64 !== 'string') {
    throw new Error('Missing image URL.');
  }

  if (urlOrBase64.startsWith('data:')) {
    if (!/^data:image\/(jpeg|png|webp|gif|avif);base64,/i.test(urlOrBase64)) {
      throw new Error('Unsupported image data URI format.');
    }
    return urlOrBase64;
  }

  if (!isAllowedStorageImageUrl(urlOrBase64)) {
    throw new Error('Image URL is not allowed. Only Benched storage images may be scanned.');
  }

  const response = await fetch(urlOrBase64, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch image (${response.status}).`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!ALLOWED_MIME.test(contentType)) {
    throw new Error('Fetched resource is not a supported raster image.');
  }

  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) {
    throw new Error('Image exceeds maximum allowed size (20MB).');
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) {
    throw new Error('Image exceeds maximum allowed size (20MB).');
  }

  const mime = contentType.split(';')[0].trim();
  return `data:${mime};base64,${buffer.toString('base64')}`;
}
