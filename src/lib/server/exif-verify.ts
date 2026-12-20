import 'server-only';

import exifr from 'exifr';
import sharp from 'sharp';

const AU_LAT_MIN = -44.0;
const AU_LAT_MAX = -10.0;
const AU_LNG_MIN = 112.0;
const AU_LNG_MAX = 154.0;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface ExifVerifyResult {
  exifVerified: boolean;
}

/**
 * Pure helper so the verification rules are easily unit-testable.
 * Never returns or logs raw GPS coordinates.
 */
export function evaluateExifFields(
  meta: {
    latitude?: unknown;
    longitude?: unknown;
    DateTimeOriginal?: unknown;
    Make?: unknown;
    Model?: unknown;
  } | null | undefined,
  nowMs = Date.now()
): ExifVerifyResult {
  if (!meta) return { exifVerified: false };

  const lat = Number(meta.latitude);
  const lng = Number(meta.longitude);
  const inAustralia =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= AU_LAT_MIN &&
    lat <= AU_LAT_MAX &&
    lng >= AU_LNG_MIN &&
    lng <= AU_LNG_MAX;

  if (!inAustralia) return { exifVerified: false };

  const rawDate = meta.DateTimeOriginal;
  const photoTime =
    rawDate instanceof Date
      ? rawDate.getTime()
      : typeof rawDate === 'string' || typeof rawDate === 'number'
        ? new Date(rawDate).getTime()
        : NaN;

  const ageMs = nowMs - photoTime;
  const isFresh = Number.isFinite(photoTime) && ageMs >= -60 * 60 * 1000 && ageMs <= SEVEN_DAYS_MS;
  if (!isFresh) return { exifVerified: false };

  const hasCameraHardware =
    (typeof meta.Make === 'string' && meta.Make.trim().length > 0) ||
    (typeof meta.Model === 'string' && meta.Model.trim().length > 0);

  return { exifVerified: hasCameraHardware };
}

/**
 * Inspects EXIF metadata in memory and returns ONLY `{ exifVerified: boolean }`.
 * Raw GPS coordinates are discarded immediately and never returned or logged.
 */
export async function verifyExifMetadata(buffer: Buffer): Promise<ExifVerifyResult> {
  try {
    const parsed = await exifr.parse(buffer, {
      gps: true,
      tiff: true,
      exif: true,
    });
    return evaluateExifFields(parsed);
  } catch {
    return { exifVerified: false };
  }
}

/**
 * Auto-orients using the EXIF orientation tag, strips 100% of EXIF/GPS/device metadata
 * (by omitting `.withMetadata()`), and optimizes to WebP at quality 82.
 */
export async function stripAndOptimizeImage(buffer: Buffer): Promise<Buffer> {
  return await sharp(buffer).rotate().webp({ quality: 82 }).toBuffer();
}
