'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Footprints, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMySize } from '@/hooks/use-my-size';

/**
 * Shown on the homepage ONLY for returning users who have saved shoe sizes.
 * Gives them a one-click jump to freshly listed shoes in their size(s).
 */
export function SizeDropNotice() {
  const { sizes, hydrated } = useMySize();
  const [dismissed, setDismissed] = useState(false);

  if (!hydrated || dismissed || sizes.length === 0) return null;

  const sizeLabel = sizes.length === 1 ? `US ${sizes[0]}` : `US ${sizes.join(', ')}`;
  const href = `/shoes?sizes=${encodeURIComponent(sizes.join(','))}`;

  return (
    <div className="bg-primary/10 border-y border-primary/20">
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-foreground">
          <Footprints className="h-4 w-4 text-primary shrink-0" />
          <span>
            Shoes in your size (<strong>{sizeLabel}</strong>) have just been listed!
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" asChild className="h-7 text-xs font-bold">
            <Link href={href}>
              View my size
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss size notice"
            className="p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
