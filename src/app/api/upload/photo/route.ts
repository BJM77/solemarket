import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getStorage } from 'firebase-admin/storage';
import { authAdmin } from '@/lib/firebase/admin';
import { checkRateLimit } from '@/lib/rate-limit-guard';
import { stripAndOptimizeImage, verifyExifMetadata } from '@/lib/server/exif-verify';

export const runtime = 'nodejs';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/avif', 'image/heic', 'image/heif']);

/**
 * Authenticated listing photo upload route:
 * 1. Verifies Firebase ID token (Bearer header) or session cookie.
 * 2. Rate-limits per user (40 uploads / 10 min).
 * 3. Inspects EXIF GPS/Date/Camera metadata in memory -> `{ exifVerified: boolean }` (never stores/logs GPS).
 * 4. Strips 100% of metadata, auto-orients, and converts to optimized `.webp` (q=82) via `sharp`.
 * 5. Uploads clean `.webp` to Firebase Storage under `products/{uid}/...` with a download token.
 */
export async function POST(request: NextRequest) {
  try {
    let uid: string | null = null;
    const authHeader = request.headers.get('authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await authAdmin.verifyIdToken(authHeader.slice(7), true);
        uid = decoded.uid;
      } catch {
        uid = null;
      }
    }
    if (!uid) {
      const session = request.cookies.get('session')?.value || request.cookies.get('__session')?.value;
      if (session) {
        try {
          const decoded = await authAdmin.verifySessionCookie(session, true);
          uid = decoded.uid;
        } catch {
          uid = null;
        }
      }
    }
    if (!uid) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit('photo-upload', {
      limit: 40,
      windowSeconds: 600,
      identifier: uid,
      persistent: true,
    });
    if (!allowed) {
      return NextResponse.json({ error: 'Too many uploads. Please wait a few minutes.' }, { status: 429 });
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Missing image file.' }, { status: 400 });
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'Image must be between 1 byte and 20MB.' }, { status: 413 });
    }
    const contentType = (file.type || '').toLowerCase();
    if (!ALLOWED_MIME.has(contentType)) {
      return NextResponse.json({ error: 'Unsupported image format.' }, { status: 415 });
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());

    // 1. Inspect EXIF in memory (raw GPS discarded immediately)
    const { exifVerified } = await verifyExifMetadata(rawBuffer);

    // 2. Strip 100% of metadata, auto-rotate upright, optimize to WebP q=82
    const cleanWebp = await stripAndOptimizeImage(rawBuffer);

    // 3. Upload clean WebP to Firebase Storage under the user's own products folder
    const bucketName =
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
      process.env.FIREBASE_STORAGE_BUCKET;
    const bucket = bucketName ? getStorage().bucket(bucketName) : getStorage().bucket();
    const filePath = `products/${uid}/${Date.now()}_${crypto.randomUUID()}.webp`;
    const downloadToken = crypto.randomUUID();
    const storageFile = bucket.file(filePath);

    await storageFile.save(cleanWebp, {
      metadata: {
        contentType: 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
      resumable: false,
    });

    const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(filePath)}?alt=media&token=${downloadToken}`;

    return NextResponse.json({
      url,
      exifVerified,
      verifiedAt: exifVerified ? new Date().toISOString() : null,
      bytes: cleanWebp.byteLength,
    });
  } catch (error) {
    console.error('Photo upload error:', error);
    return NextResponse.json({ error: 'Failed to process and upload image.' }, { status: 500 });
  }
}
