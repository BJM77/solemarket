'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { DollarSign, Check, X, ArrowLeftRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useUser } from '@/firebase';
import { getIdTokenLazy } from '@/lib/firebase/lazy';
import { useToast } from '@/hooks/use-toast';
import {
  acceptBidAction,
  counterBidAction,
  getSellerProductsWithOffers,
  rejectBidAction,
} from '@/app/actions/marketplace/bidding';
import type { Bid, Product } from '@/lib/types';

interface PendingOfferRow {
  product: Product;
  bid: Bid;
}

export function SellerOffersBell() {
  const { user } = useUser();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [offers, setOffers] = useState<PendingOfferRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [counterTargetId, setCounterTargetId] = useState<string | null>(null);
  const [counterValue, setCounterValue] = useState('');

  const loadOffers = useCallback(async () => {
    if (!user?.uid) {
      setOffers([]);
      return;
    }
    try {
      const idToken = await getIdTokenLazy();
      if (!idToken) return;
      const products = await getSellerProductsWithOffers(idToken);
      const rows: PendingOfferRow[] = [];
      for (const product of products) {
        for (const bid of product.bids || []) {
          if (bid.status === 'pending') {
            rows.push({ product, bid });
          }
        }
      }
      setOffers(rows);
    } catch {
      // Silently ignore transient fetch issues
    }
  }, [user?.uid]);

  useEffect(() => {
    loadOffers();
    let lastFetch = Date.now();
    const onFocus = () => {
      if (Date.now() - lastFetch < 30_000) return;
      lastFetch = Date.now();
      loadOffers();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadOffers]);

  if (!user || offers.length === 0) return null;

  const handleAction = async (
    type: 'accept' | 'reject' | 'counter',
    productId: string,
    bidId: string
  ) => {
    setBusyId(bidId);
    try {
      const idToken = await getIdTokenLazy();
      if (!idToken) throw new Error('Please sign in again.');

      let res: { success: boolean; error?: string; message?: string };
      if (type === 'accept') {
        res = await acceptBidAction(productId, idToken, bidId);
      } else if (type === 'reject') {
        res = await rejectBidAction(productId, idToken, bidId);
      } else {
        const amt = Number(counterValue);
        if (!Number.isFinite(amt) || amt <= 0) {
          toast({ title: 'Enter a valid counter amount', variant: 'destructive' });
          setBusyId(null);
          return;
        }
        res = await counterBidAction(productId, idToken, bidId, amt);
      }

      if (!res.success) {
        toast({ title: 'Action failed', description: res.error, variant: 'destructive' });
        return;
      }

      toast({ title: res.message || 'Offer updated' });
      setCounterTargetId(null);
      setCounterValue('');
      setOffers((prev) => prev.filter((row) => row.bid.id !== bidId));
    } catch (err: any) {
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (v) loadOffers(); }}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          title={`${offers.length} pending buyer offer${offers.length === 1 ? '' : 's'}`}
          aria-label={`Pending offers (${offers.length})`}
        >
          <DollarSign className="h-5 w-5 text-amber-600" />
          <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-[10px] font-black text-white shadow">
            {offers.length}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 sm:w-96 p-3 space-y-2.5">
        <div className="flex items-center justify-between border-b pb-2">
          <h4 className="text-xs font-black uppercase tracking-wider">
            Pending Offers ({offers.length})
          </h4>
          <Link
            href="/seller/dashboard"
            onClick={() => setOpen(false)}
            className="text-[11px] font-semibold text-primary hover:underline"
          >
            Seller Dashboard
          </Link>
        </div>

        <div className="max-h-80 overflow-y-auto space-y-2.5 pr-0.5">
          {offers.map(({ product, bid }) => {
            const isBusy = busyId === bid.id;
            const isCountering = counterTargetId === bid.id;
            return (
              <div
                key={bid.id}
                className="rounded-xl border bg-muted/30 p-2.5 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/product/${product.id}`}
                      onClick={() => setOpen(false)}
                      className="font-bold text-foreground hover:text-primary line-clamp-1"
                    >
                      {product.title}
                    </Link>
                    <p className="text-[11px] text-muted-foreground">
                      From <span className="font-semibold text-foreground">{bid.bidderName || 'Buyer'}</span> · Listed ${Number(product.price || 0).toFixed(2)}
                    </p>
                  </div>
                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-black text-amber-700 dark:text-amber-400 shrink-0">
                    ${Number(bid.amount || 0).toFixed(2)}
                  </span>
                </div>

                {isCountering ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="1"
                      step="0.01"
                      value={counterValue}
                      onChange={(e) => setCounterValue(e.target.value)}
                      placeholder="Counter $"
                      className="h-7 text-xs bg-background"
                    />
                    <Button
                      size="sm"
                      className="h-7 px-2 text-xs font-bold"
                      disabled={isBusy}
                      onClick={() => handleAction('counter', product.id, bid.id)}
                    >
                      {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Send'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-1.5 text-xs"
                      onClick={() => setCounterTargetId(null)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      className="h-7 flex-1 gap-1 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                      disabled={isBusy}
                      onClick={() => handleAction('accept', product.id, bid.id)}
                    >
                      {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 flex-1 gap-1 text-[11px] font-bold"
                      disabled={isBusy}
                      onClick={() => {
                        setCounterTargetId(bid.id);
                        setCounterValue(String(Math.round((Number(product.price || 0) + Number(bid.amount || 0)) / 2)));
                      }}
                    >
                      <ArrowLeftRight className="h-3 w-3" />
                      Counter
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px] font-bold text-destructive hover:text-destructive"
                      disabled={isBusy}
                      onClick={() => handleAction('reject', product.id, bid.id)}
                    >
                      Decline
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
