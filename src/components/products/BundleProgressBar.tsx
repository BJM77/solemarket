'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sparkles, ShoppingBag, ArrowRight, X } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { formatMoney } from '@/lib/tier-bundles';
import { Button } from '@/components/ui/button';

const HIDDEN_PATH_PREFIXES = [
  '/checkout',
  '/admin',
  '/sell',
  '/seller/dashboard',
  '/messages',
  '/samcam',
  '/procam',
  '/coincam',
  '/shoecam',
  '/gradecam',
  '/autocard',
  '/lockstage',
  '/list-test',
  '/loupe',
  '/sign-in',
  '/sign-up',
];

export function BundleProgressBar() {
  const pathname = usePathname();
  const { pricing, itemCount, isCartOpen, setIsCartOpen } = useCart();
  const [dismissedSig, setDismissedSig] = useState<string | null>(null);

  if (isCartOpen) return null;
  if (pathname && HIDDEN_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  const nudges = pricing?.tierNudges ?? [];
  if (nudges.length === 0) return null;

  // Prioritize the tier closest to completion (smallest remaining > 0), else show applied deal
  const active =
    [...nudges].filter((n) => n.remaining > 0).sort((a, b) => a.remaining - b.remaining)[0] ||
    nudges[0];

  const totalSavings = pricing?.savings ?? 0;
  const sig = `${itemCount}-${totalSavings}-${active.key}-${active.inCart}`;
  if (dismissedSig === sig) return null;

  const qtyPerSet = active.rule.quantity;
  const filledInCurrentSet = active.remaining === 0 ? qtyPerSet : qtyPerSet - active.remaining;
  const pct = Math.min(100, Math.round((filledInCurrentSet / qtyPerSet) * 100));
  const isComplete = active.remaining === 0;

  const mixHint =
    active.tier === 'gold'
      ? 'Mix & match Gold, Silver & Bronze cards'
      : active.tier === 'silver'
        ? 'Mix & match Silver & Bronze cards'
        : null;

  return (
    <div className="fixed bottom-[72px] md:bottom-4 inset-x-0 z-40 px-3 pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-xl rounded-2xl border border-primary/30 bg-background/95 backdrop-blur-md shadow-xl px-3.5 py-2.5 flex items-center gap-2.5">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <span className="flex items-center gap-1.5 truncate">
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="truncate">{active.message}</span>
            </span>
            <span className="text-[11px] font-black text-primary shrink-0">
              {filledInCurrentSet}/{qtyPerSet}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
            <div
              className={
                isComplete
                  ? 'h-full bg-emerald-500 transition-all duration-300'
                  : 'h-full bg-primary transition-all duration-300'
              }
              style={{ width: `${pct}%` }}
            />
          </div>

          {mixHint && !isComplete && (
            <p className="text-[10px] font-medium text-muted-foreground truncate">
              {mixHint}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isComplete && (
            <Button asChild size="sm" variant="outline" className="h-8 px-2.5 text-xs font-bold">
              <Link href={`/cards?tier=${active.tier}&group=cards`}>
                Add {active.remaining} <ArrowRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          )}
          <Button size="sm" className="h-8 px-2.5 text-xs font-bold gap-1" onClick={() => setIsCartOpen(true)}>
            <ShoppingBag className="h-3.5 w-3.5" />
            {totalSavings > 0 ? `Save ${formatMoney(totalSavings)}` : 'Cart'}
          </Button>
          <button
            type="button"
            onClick={() => setDismissedSig(sig)}
            aria-label="Dismiss bundle progress bar"
            title="Hide"
            className="h-7 w-7 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
