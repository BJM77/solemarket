import { NextRequest, NextResponse } from 'next/server';
import { reportError } from '@/lib/error-handling';
import { checkRateLimit } from '@/lib/rate-limit-guard';

const MAX_BODY_BYTES = 4096;
const MAX_MESSAGE_CHARS = 500;
const ALLOWED_CONTEXT_KEYS = new Set(['url', 'pathname', 'component', 'digest', 'code']);

export async function POST(request: NextRequest) {
  if (!(await checkRateLimit('log-error', { limit: 20, windowSeconds: 60 }))) {
    return NextResponse.json({ success: false }, { status: 429 });
  }
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return NextResponse.json({ success: false, error: 'Payload too large' }, { status: 413 });
    }
    const body = JSON.parse(raw);
    const message = String(body?.message || 'Unknown Client Error').slice(0, MAX_MESSAGE_CHARS);
    const safeContext: Record<string, string> = {};
    if (body?.context && typeof body.context === 'object') {
      for (const [k, v] of Object.entries(body.context)) {
        if (ALLOWED_CONTEXT_KEYS.has(k) && v !== undefined && v !== null) {
          safeContext[k] = String(v).slice(0, 300);
        }
      }
    }
    await reportError(message, {
      ...safeContext,
      clientTime: typeof body?.clientTime === 'string' ? body.clientTime.slice(0, 64) : undefined,
      ip: request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || 'unknown').split(',').pop()?.trim() || 'unknown',
      userAgent: (request.headers.get('user-agent') || 'unknown').slice(0, 200),
    });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid error report' }, { status: 400 });
  }
}
