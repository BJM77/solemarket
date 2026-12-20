'use client';

import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils/ui';

interface PayIdSafetyBannerProps {
  role: 'buyer' | 'seller';
  className?: string;
}

export function PayIdSafetyBanner({ role, className }: PayIdSafetyBannerProps) {
  if (role === 'seller') {
    return (
      <div
        role="alert"
        className={cn(
          'rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-100 space-y-1',
          className
        )}
      >
        <div className="flex items-center gap-1.5 font-black text-amber-800 dark:text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          PayID Scam Alert
        </div>
        <p className="leading-relaxed">
          PayID has <strong>NO &ldquo;business account limits&rdquo;</strong> and{' '}
          <strong>NEVER requires you to pay a fee or click an email link</strong> to receive funds.
          Only release or ship items once the money visibly clears in your actual banking app.
        </p>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={cn(
        'rounded-xl border border-sky-500/40 bg-sky-500/10 p-3.5 text-xs text-sky-950 dark:text-sky-100 space-y-1',
        className
      )}
    >
      <div className="flex items-center gap-1.5 font-black text-sky-800 dark:text-sky-300">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        First-Time PayID Hold &amp; Safety Check
      </div>
      <p className="leading-relaxed">
        Australian banks commonly hold first-time PayID transfers to a new recipient for up to{' '}
        <strong>24 hours</strong>. Confirm the recipient name displayed by your bank matches the
        seller before approving — and only pay the PayID shown inside this Benched order.
      </p>
    </div>
  );
}
