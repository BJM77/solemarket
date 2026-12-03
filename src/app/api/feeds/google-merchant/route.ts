import { merchantFeedResponse } from '@/lib/seo/merchant-feed-response.server';

export const revalidate = 3600;

/** Older URL for the same feed; the canonical one is /feeds/google-merchant.xml. */
export async function GET(request: Request) {
  return merchantFeedResponse(request);
}
