import { NextRequest, NextResponse } from 'next/server';
import { isAllowedStorageImageUrl } from '@/lib/facebook-export/helpers';
import { memoryRateLimit } from '@/lib/rate-limit-guard';
import { afterRoute, guardRoute, reportDenied } from '@/lib/security/server';
import { authAdmin } from '@/lib/firebase/admin';

/**
 * Same-origin copy of a listing photo, so the browser can draw it on a canvas
 * (Firebase Storage sends no CORS headers for benched.au). Requires an authenticated
 * session AND only fetches images in this project's own storage bucket.
 */
export const runtime = 'nodejs';

const MAX_BYTES = 25 * 1024 * 1024;

async function isAuthenticatedRequest(request: NextRequest): Promise<boolean> {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    try {
      await authAdmin.verifyIdToken(authHeader.slice(7));
      return true;
    } catch {
      // fall through to cookie check
    }
  }
  const sessionCookie = request.cookies.get('session')?.value;
  if (sessionCookie) {
    try {
      await authAdmin.verifySessionCookie(sessionCookie, false);
      return true;
    } catch {
      try {
        await authAdmin.verifyIdToken(sessionCookie);
        return true;
      } catch {
        return false;
      }
    }
  }
  return false;
}

export async function GET(request: NextRequest) {
  const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (!memoryRateLimit('image-proxy:' + ip, 120, 60_000)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
  if (!(await isAuthenticatedRequest(request))) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const target = request.nextUrl.searchParams.get('url') || '';
  if (!isAllowedStorageImageUrl(target)) {
    await reportDenied(request, 'public_api', 'Image proxy asked for a non-benched URL');
    return NextResponse.json({ error: 'Unsupported image URL' }, { status: 400 });
  }
  const blocked = await guardRoute(request, 'public_api');
  if (blocked) return blocked;
  try {
    const upstream = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!upstream.ok) return NextResponse.json({ error: 'Image not available' }, { status: upstream.status === 404 ? 404 : 502 });
    const type = upstream.headers.get('content-type') || '';
    if (!/^image\/(jpeg|png|webp|gif|avif)/i.test(type)) {
      return NextResponse.json({ error: 'Not an image' }, { status: 415 });
    }
    const declared = Number(upstream.headers.get('content-length') || 0);
    if (declared > MAX_BYTES) return NextResponse.json({ error: 'Image too large' }, { status: 413 });
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return NextResponse.json({ error: 'Image too large' }, { status: 413 });
    await afterRoute(request, 'public_api', buf.byteLength);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Image fetch failed' }, { status: 502 });
  }
}
