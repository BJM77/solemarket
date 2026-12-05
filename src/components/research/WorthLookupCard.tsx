'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, PlusCircle, Search, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { searchEbaySoldListings } from '@/app/actions/system/ebay';
import type { EbaySearchResult } from '@/types/priget';

export function WorthLookupCard({ compact = false }: { compact?: boolean }) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<EbaySearchResult[]>([]);
  const [searched, setSearched] = useState(false);

  const stats = useMemo(() => {
    const prices = results
      .map((r) => Number(r.price))
      .filter((p) => Number.isFinite(p) && p > 0)
      .sort((a, b) => a - b);
    if (prices.length === 0) return null;
    const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
    const mid = Math.floor(prices.length / 2);
    const median = prices.length % 2 === 0 ? (prices[mid - 1] + prices[mid]) / 2 : prices[mid];
    return { count: prices.length, avg, median, low: prices[0], high: prices[prices.length - 1] };
  }, [results]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const data = await searchEbaySoldListings(query.trim());
      setResults(data || []);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={compact ? 'max-w-7xl mx-auto px-4 py-6' : 'max-w-3xl mx-auto'}>
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/15 text-primary">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight">What&apos;s It Worth?</h2>
              <p className="text-xs text-muted-foreground">
                Check recent Australian sold prices for basketball shoes or cards — then list in one click.
              </p>
            </div>
          </div>
          {compact && (
            <Link href="/value" className="text-xs font-semibold text-primary hover:underline shrink-0">
              Full lookup →
            </Link>
          )}
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='e.g. "Kobe 6 Grinch US 11" or "Wembanyama Prizm Silver"'
              className="pl-9 h-11"
            />
          </div>
          <Button type="submit" disabled={loading} className="h-11 px-6 font-bold">
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Check Value
          </Button>
        </form>

        {searched && !loading && stats && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-muted/60 border border-border p-3">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Average</div>
                <div className="text-xl font-black">${stats.avg.toFixed(0)}</div>
              </div>
              <div className="rounded-xl bg-primary/10 border border-primary/20 p-3">
                <div className="text-[10px] uppercase tracking-wider text-primary font-semibold">Median</div>
                <div className="text-xl font-black text-primary">${stats.median.toFixed(0)}</div>
              </div>
              <div className="rounded-xl bg-muted/60 border border-border p-3">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Low</div>
                <div className="text-xl font-black">${stats.low.toFixed(0)}</div>
              </div>
              <div className="rounded-xl bg-muted/60 border border-border p-3">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">High</div>
                <div className="text-xl font-black">${stats.high.toFixed(0)}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-muted-foreground">
                Based on {stats.count} recent AU sold comps
              </span>
              <Button size="sm" asChild className="font-bold">
                <Link
                  href={`/sell/create?title=${encodeURIComponent(query.trim())}&price=${Math.round(stats.median)}`}
                >
                  <PlusCircle className="h-4 w-4 mr-1.5" />
                  List it now at ${Math.round(stats.median)}
                </Link>
              </Button>
            </div>
          </div>
        )}

        {searched && !loading && !stats && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
            <span>No recent AU sold matches found for &ldquo;{query}&rdquo;.</span>
            <Button size="sm" variant="outline" asChild>
              <Link href={`/sell/create?title=${encodeURIComponent(query.trim())}`}>
                List it anyway
              </Link>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
