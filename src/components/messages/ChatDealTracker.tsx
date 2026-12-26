'use client';

import { useState } from 'react';
import { CheckCircle2, Circle, Truck, ExternalLink, Handshake } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PayIdSafetyBanner } from '@/components/trust/PayIdSafetyBanner';
import {
  buildTrackingUrl,
  CARRIER_LABELS,
  type ChatDealState,
  type DealStep,
} from '@/lib/messaging/deal-tracker';

const STEPS: { key: DealStep; label: string }[] = [
  { key: 'agreed', label: 'Agreed' },
  { key: 'paid', label: 'Paid / Cash' },
  { key: 'shipped', label: 'Posted / Met' },
  { key: 'completed', label: 'Completed' },
];

export function ChatDealTracker({
  deal,
  currentUserId,
  onUpdateStep,
}: {
  deal: ChatDealState;
  currentUserId: string;
  onUpdateStep: (
    nextStep: DealStep,
    trackingNumber?: string,
    carrier?: ChatDealState['carrier']
  ) => Promise<void>;
}) {
  const [tracking, setTracking] = useState(deal.trackingNumber || '');
  const [carrier, setCarrier] = useState<NonNullable<ChatDealState['carrier']>>(
    deal.carrier || 'auspost'
  );
  const [saving, setSaving] = useState(false);

  const isSeller = currentUserId === deal.sellerId;
  const activeIdx = STEPS.findIndex((s) => s.key === deal.step);

  const advance = async (
    next: DealStep,
    trackNum?: string,
    selectedCarrier?: ChatDealState['carrier']
  ) => {
    setSaving(true);
    try {
      await onUpdateStep(next, trackNum, selectedCarrier);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-b bg-muted/30 px-4 py-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide">
          <Handshake className="h-4 w-4 text-primary" />
          <span>Deal: ${Number(deal.agreedPrice || 0).toFixed(2)} AUD</span>
          <span className="text-muted-foreground font-semibold">
            ({deal.fulfillment === 'pickup' ? 'Perth Pickup' : 'AusPost'})
          </span>
        </div>

        <div className="flex items-center gap-2">
          {STEPS.map((s, idx) => {
            const done = idx <= activeIdx;
            return (
              <div key={s.key} className="flex items-center gap-1 text-[11px] font-bold">
                {done ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Circle className="h-3.5 w-3.5 text-muted-foreground/50" />
                )}
                <span
                  className={
                    done
                      ? 'text-foreground hidden sm:inline'
                      : 'text-muted-foreground hidden sm:inline'
                  }
                >
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {deal.step === 'agreed' && deal.fulfillment === 'postage' && (
        <PayIdSafetyBanner role={isSeller ? 'seller' : 'buyer'} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {deal.trackingNumber && (
          <a
            href={buildTrackingUrl(deal.trackingNumber, deal.carrier)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary hover:bg-primary/20"
          >
            <Truck className="h-3.5 w-3.5" />
            Track {CARRIER_LABELS[deal.carrier || 'auspost']}: {deal.trackingNumber}
            <ExternalLink className="h-3 w-3" />
          </a>
        )}

        {isSeller && deal.step === 'agreed' && (
          <Button size="sm" disabled={saving} onClick={() => advance('paid')}>
            Confirm Payment Cleared in Bank
          </Button>
        )}

        {isSeller && deal.step === 'paid' && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            {deal.fulfillment === 'postage' && (
              <>
                <select
                  value={carrier}
                  onChange={(e) => setCarrier(e.target.value as NonNullable<ChatDealState['carrier']>)}
                  aria-label="Shipping carrier"
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="auspost">AusPost</option>
                  <option value="team_global_express">Team Global Express</option>
                  <option value="sendle">Sendle</option>
                </select>
                <Input
                  value={tracking}
                  onChange={(e) => setTracking(e.target.value)}
                  placeholder={`${CARRIER_LABELS[carrier]} tracking #`}
                  className="h-8 text-xs max-w-[200px]"
                />
              </>
            )}
            <Button
              size="sm"
              disabled={saving || (deal.fulfillment === 'postage' && !tracking.trim())}
              onClick={() => advance('shipped', tracking.trim() || undefined, carrier)}
            >
              {deal.fulfillment === 'pickup'
                ? 'Mark Handed Over'
                : 'Save Tracking & Mark Posted'}
            </Button>
          </div>
        )}

        {!isSeller && deal.step === 'shipped' && (
          <Button size="sm" disabled={saving} onClick={() => advance('completed')}>
            Confirm Received &amp; Complete Deal
          </Button>
        )}
      </div>
    </div>
  );
}
