'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bell, Footprints, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { POPULAR_US_SIZES, useMySize } from '@/hooks/use-my-size';

export function MySizeBar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { sizes, toggleSize, clearSizes, hydrated } = useMySize();
  const autoAppliedRef = useRef(false);

  // On return visits to /shoes with no sizes param in the URL, auto-apply saved sizes once.
  useEffect(() => {
    if (!hydrated || autoAppliedRef.current) return;
    autoAppliedRef.current = true;
    const urlSizes = searchParams.get('sizes');
    if (!urlSizes && sizes.length > 0) {
      const params = new URLSearchParams(searchParams.toString());
      params.set('sizes', sizes.join(','));
      router.replace(`/shoes?${params.toString()}`, { scroll: false });
    }
  }, [hydrated, sizes, searchParams, router]);

  const applySizesToUrl = (next: string[]) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next.length > 0) {
      params.set('sizes', next.join(','));
    } else {
      params.delete('sizes');
    }
    const qs = params.toString();
    router.replace(qs ? `/shoes?${qs}` : '/shoes', { scroll: false });
  };

  const handleToggle = (s: string) => {
    const next = sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s];
    toggleSize(s);
    applySizesToUrl(next);
  };

  const handleClear = () => {
    clearSizes();
    applySizesToUrl([]);
  };

  // Always render the bar (empty selection until saved sizes load from the browser) so it is in
  // the server HTML. Returning null until hydration made it pop in and push the grid down (CLS).
  return (
    <section
      aria-label="Filter shoes by your saved sizes"
      className="border-b border-border bg-muted/40 py-3"
    >
      <div className="container mx-auto px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <div className="p-1.5 rounded-lg bg-primary/15 text-primary">
            <Footprints className="h-4 w-4" />
          </div>
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-foreground">
              {sizes.length > 0 ? `My Sizes: US ${sizes.join(', ')}` : 'Select Your Shoe Size(s)'}
            </span>
            <span className="hidden sm:inline text-xs text-muted-foreground ml-2">
              {sizes.length > 0
                ? 'Saved for your next visit'
                : 'Pick one or more US sizes — we’ll remember them'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {POPULAR_US_SIZES.map((s) => {
            const active = sizes.includes(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() => handleToggle(s)}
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

        {sizes.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="outline" asChild className="h-8 text-xs font-semibold">
              <Link href={`/wanted?q=${encodeURIComponent(`US ${sizes.join(' / ')} basketball shoes`)}`}>
                <Bell className="mr-1.5 h-3.5 w-3.5 text-primary" />
                Alert me
              </Link>
            </Button>
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear saved shoe sizes"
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
