import { merchantFeedResponse } from '@/lib/seo/merchant-feed-response.server';

export const revalidate = 3600;

/** Google Merchant Center product feed: https://benched.au/feeds/google-merchant.xml */
export async function GET(request: Request) {
  return merchantFeedResponse(request);
}
