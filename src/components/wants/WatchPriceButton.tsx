'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BellRing, BellPlus, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { getIdTokenLazy as getCurrentUserIdToken } from '@/lib/firebase/lazy';
import { getWatchStatusAction, unwatchListingAction, watchListingAction } from '@/app/actions/wants/wants';
import { cn } from '@/lib/utils/ui';

/**
 * "Watch price" toggle on a listing: the buyer gets a bell alert (and a push, if they turned
 * notifications on) when the price drops. Hidden from the seller and on listings that aren't live.
 */
export default function WatchPriceButton({ productId, sellerId, available, className }: { productId: string; sellerId?: string; available: boolean; className?: string }) {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [watching, setWatching] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!user?.uid) { setWatching(false); return; }
    (async () => {
      const token = await getCurrentUserIdToken();
      if (!token) return;
      const r = await getWatchStatusAction(token, productId);
      if (!cancelled && r.success) setWatching(r.watching);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [user?.uid, productId]);

  if (!available || (user?.uid && user.uid === sellerId)) return null;

  const toggle = async () => {
    if (!user) {
      const here = typeof window !== 'undefined' ? window.location.pathname : '/';
      router.push(`/sign-in?redirect=${encodeURIComponent(here)}`);
      return;
    }
    setBusy(true);
    try {
      const token = await getCurrentUserIdToken();
      if (!token) throw new Error('Please sign in again.');
      if (watching) {
        const r = await unwatchListingAction(token, productId);
        if (!r.success) throw new Error(r.error);
        setWatching(false);
        toast({ title: 'Stopped watching this listing' });
      } else {
        const r = await watchListingAction(token, productId);
        if (!r.success) throw new Error(r.error);
        setWatching(true);
        toast({
          title: 'Watching this price',
          description: (
            <span>We&apos;ll alert you if the price drops. Set a target price in <Link href="/wants" className="underline font-semibold">My Wants</Link>.</span>
          ),
        });
      }
    } catch (e: any) {
      toast({ title: 'Could not update', description: e?.message || 'Please try again.', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const on = watching === true;
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggle}
      disabled={busy || watching === null}
      aria-pressed={on}
      aria-label={on ? 'Stop watching price' : 'Watch price: alert me if it drops'}
      title={on ? 'Watching price (tap to stop)' : 'Watch price'}
      data-testid="watch-price"
      className={cn('rounded-full hover:bg-orange-50', on && 'text-primary bg-orange-50', className)}
    >
      {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : on ? <BellRing className="h-6 w-6" /> : <BellPlus className="h-6 w-6" />}
    </Button>
  );
}
