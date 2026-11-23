import { NextResponse } from 'next/server';
import { getFilterAvailability } from '@/lib/filters/availability.server';
import type { FilterStorefront } from '@/lib/filters/availability';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function storefrontOf(value: string | null): FilterStorefront {
  if (value === 'coins' || value === 'pokemon') return value;
  return 'basketball';
}

/** GET /api/filters/availability?storefront=basketball&category=Sneakers */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const storefront = storefrontOf(url.searchParams.get('storefront'));
  const category = url.searchParams.get('category') || undefined;
  try {
    const availability = await getFilterAvailability({ storefront, category });
    return NextResponse.json(
      { availability },
      { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=600' } },
    );
  } catch (e) {
    console.error('[filter-availability] failed', e);
    return NextResponse.json(
      { availability: null, error: 'unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
