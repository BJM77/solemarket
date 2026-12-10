import { NextRequest, NextResponse } from 'next/server';
import { isAllowedStorageImageUrl } from '@/lib/facebook-export/helpers';
import { memoryRateLimit } from '@/lib/rate-limit-guard';

/**
 * Same-origin copy of a listing photo, so the browser can draw it on a canvas
 * (Firebase Storage sends no CORS headers for benched.au). Only images in this
 * project's own storage bucket are fetched, so this can't be used as an open proxy.
 */
export const runtime = 'nodejs';

const MAX_BYTES = 25 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const target = request.nextUrl.searchParams.get('url') || '';
  if (!isAllowedStorageImageUrl(target)) {
    return NextResponse.json({ error: 'Unsupported image URL' }, { status: 400 });
  }
  const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (!memoryRateLimit('image-proxy:' + ip, 120, 60_000)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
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
