'use client';

import Link from 'next/link';
import { Bell, Footprints, ArrowRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { POPULAR_US_SIZES, useMySize } from '@/hooks/use-my-size';

export function MySizeBar() {
  const { size, setSize, hydrated } = useMySize();

  if (!hydrated) return null;

  return (
    <section
      aria-label="Shop by your shoe size"
      className="border-y border-border bg-muted/40 py-3"
    >
      <div className="max-w-7xl mx-auto px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <div className="p-1.5 rounded-lg bg-primary/15 text-primary">
            <Footprints className="h-4 w-4" />
          </div>
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-foreground">
              {size ? `Your Size: US ${size}` : 'Pick Your Hoop Size'}
            </span>
            <span className="hidden sm:inline text-xs text-muted-foreground ml-2">
              {size
                ? 'Saved for quick filtering & drop alerts'
                : 'Filter 2nd-hand basketball shoes in one tap'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {POPULAR_US_SIZES.map((s) => {
            const active = size === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setSize(active ? null : s)}
                aria-pressed={active}
                className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-background text-foreground border-border hover:border-primary/60'
                }`}
              >
                US {s}
              </button>
            );
          })}
        </div>

        {size && (
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" asChild className="h-8 text-xs font-bold">
              <Link href={`/shoes?size=${encodeURIComponent(size)}`}>
                Shop US {size}
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
            <Button size="sm" variant="outline" asChild className="h-8 text-xs font-semibold">
              <Link href={`/wanted?q=${encodeURIComponent(`US ${size} basketball shoes`)}`}>
                <Bell className="mr-1.5 h-3.5 w-3.5 text-primary" />
                Alert me
              </Link>
            </Button>
            <button
              type="button"
              onClick={() => setSize(null)}
              aria-label="Clear saved shoe size"
              className="p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
