export type DealStep = 'agreed' | 'paid' | 'shipped' | 'completed';

export interface ChatDealState {
  step: DealStep;
  agreedPrice: number;
  fulfillment: 'pickup' | 'postage';
  sellerId: string;
  buyerId: string;
  trackingNumber?: string;
  carrier?: 'auspost' | 'team_global_express' | 'sendle' | 'other';
  updatedAt: string;
}

export const CARRIER_LABELS: Record<NonNullable<ChatDealState['carrier']>, string> = {
  auspost: 'AusPost',
  team_global_express: 'Team Global Express',
  sendle: 'Sendle',
  other: 'Courier',
};

export function buildTrackingUrl(
  trackingNumber: string,
  carrier: ChatDealState['carrier'] = 'auspost'
): string {
  const clean = trackingNumber.trim().replace(/\s+/g, '');
  if (carrier === 'team_global_express') {
    return `https://teamglobalexp.com/track?track-id=${encodeURIComponent(clean)}`;
  }
  if (carrier === 'sendle') {
    return `https://track.sendle.com/tracking?ref=${encodeURIComponent(clean)}`;
  }
  return `https://auspost.com.au/mypost/track/details/${encodeURIComponent(clean)}`;
}

export const BUYER_QUICK_REPLIES = [
  'Hi! Is this still available?',
  'Can you do local pickup in Perth?',
  'Would you post with AusPost tracking?',
  'Could I see a quick photo of the back/corners?',
];
