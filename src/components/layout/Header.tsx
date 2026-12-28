
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '../logo';
import { MobileNav } from './mobile-nav';
import HeaderActions from './HeaderActions';
import { Suspense, useEffect, useState } from 'react';
import { MainNavLinks } from './MainNavLinks';
import { Mail, Search, Wrench, X } from 'lucide-react';
import { Button } from '../ui/button';
import { useMobileNav } from '@/context/MobileNavContext';
import { MarketTicker } from '../home/MarketTicker';
import { cn } from "@/lib/utils/ui";
import { shouldHideMarketTicker } from '@/lib/utils/hide-market-ticker';
import { PrefetchLikelyRoutes } from './PrefetchLikelyRoutes';
import { DesktopInlineSearch, MobileInlineSearch } from '../search/InlineSearch';
import { RecentlyViewedStrip } from '../search/RecentlyViewedStrip';
import { useSiteConfig } from '@/providers/SiteConfigProvider';

export default function Header() {
  const [isClient, setIsClient] = useState(false);
  const [showConstructionModal, setShowConstructionModal] = useState(false);
  const pathname = usePathname();
  const { isPinned } = useMobileNav();
  const { config: siteConfig } = useSiteConfig();
  const showConstructionBar = siteConfig?.announcement?.constructionBarEnabled !== false;
  const constructionBarText =
    siteConfig?.announcement?.constructionBarText?.trim() ||
    'Site Under Construction — New Seller Enquiries & Contact';

  const isMarketplacePage = pathname === '/browse' || pathname === '/shoes' || pathname === '/cards';
  const isHome = pathname === '/';
  const isCompactHeader = pathname === '/list-test' || pathname?.startsWith('/list-test/');

  useEffect(() => {
    setIsClient(true);
  }, []);

  // Always start every page at the very top on load & route navigation.
  // Disables browser auto scroll-restoration which jumps to the bottom when
  // Suspense sections stream in on Next.js App Router.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    if (window.location.hash) return;
    const scrollTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    scrollTop();
    const rafId = requestAnimationFrame(scrollTop);
    const tId = setTimeout(scrollTop, 120);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(tId);
    };
  }, [pathname]);

  return (
    <>
      {showConstructionBar && (
        <div className="w-full bg-amber-500 text-slate-950 text-center py-1 px-3 text-[11px] sm:text-xs font-bold tracking-wide">
          <button
            type="button"
            onClick={() => setShowConstructionModal(true)}
            className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline cursor-pointer"
          >
            <Wrench className="h-3 w-3 shrink-0" />
            <span>{constructionBarText}</span>
          </button>
        </div>
      )}

      {showConstructionModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowConstructionModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-background text-foreground p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-black tracking-tight">Site Under Construction</h2>
                  <p className="text-xs text-muted-foreground">Benched · Basketball Cards &amp; Sneakers</p>
                </div>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setShowConstructionModal(false)}
                aria-label="Close"
                className="h-8 w-8"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <p className="text-sm text-muted-foreground leading-relaxed">
              We&apos;re putting the finishing touches on Benched. Interested in selling your basketball cards or sneakers with zero seller fees? We are also actively looking for <strong className="text-foreground">financial and non-financial partners</strong> to help grow the platform across Australia.
            </p>

            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2 text-sm">
              <div className="font-bold text-foreground">New Seller &amp; Partnership Enquiries</div>
              <a
                href="mailto:support@benched.au?subject=Benched%20Enquiry%20(Seller%20%2F%20Partner)"
                className="inline-flex items-center gap-2 font-bold text-primary hover:underline break-all"
              >
                <Mail className="h-4 w-4 shrink-0" />
                support@benched.au
              </a>
              <p className="text-xs text-muted-foreground">
                Perth, WA · Australia-wide shipping &amp; local pickup
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowConstructionModal(false)}
              >
                Close
              </Button>
              <Button type="button" size="sm" asChild>
                <a href="mailto:support@benched.au?subject=Benched%20Enquiry%20(Seller%20%2F%20Partner)">
                  <Mail className="h-3.5 w-3.5 mr-1.5" />
                  Email Us
                </a>
              </Button>
            </div>
          </div>
        </div>
      )}

      <header
        className={cn(
          "flex items-center justify-between sticky top-0 z-40 bg-background/95 shadow-sm backdrop-blur-md transition-all duration-300 border-b border-border",
          isCompactHeader ? "px-3 py-1" : "px-4 py-2.5 md:px-6 md:py-4"
        )}
      >
        <div className="max-w-[1440px] w-full mx-auto flex items-center justify-between gap-2 lg:gap-8">
          <div className={cn("flex items-center gap-2 lg:gap-8 flex-1", isPinned && "w-full")}>
            {isClient && <MobileNav />}

            <Link href="/" className={cn("flex items-center", isPinned ? "hidden md:flex" : "flex")} aria-label="Back to homepage">
              <Logo
                className={cn(
                  isCompactHeader
                    ? "h-7 md:h-7 lg:h-8"
                    : isHome
                      ? "h-[54px] md:h-[72px] lg:h-[84px] max-w-[42vw] md:max-w-none"
                      : "h-[45px] md:h-12 lg:h-14"
                )}
                priority
              />
            </Link>

            {/* Desktop: inline search (results drop down below the bar) + recently viewed thumbnails */}
            <div className="hidden lg:flex flex-1 items-center gap-3 min-w-0">
              {isClient && (
                <DesktopInlineSearch
                  className={cn("w-full max-w-[336px]", isCompactHeader ? "h-8" : "h-10")}
                />
              )}
              {isClient && !isCompactHeader && <RecentlyViewedStrip className="hidden lg:flex" />}
            </div>
            
            {/* Mobile Search - ALWAYS VISIBLE; expands to a full-screen search on tap */}
            {isClient && (
              <div className="flex-1 lg:hidden mx-2 max-w-[200px] xs:max-w-none">
                <MobileInlineSearch />
              </div>
            )}
          </div>

          <div className="hidden lg:flex items-center gap-8">
            {isClient && <MainNavLinks />}
          </div>

          <div className={cn("flex items-center justify-end gap-1 md:gap-2", isPinned ? "hidden md:flex" : "flex")}>
            {/* Mobile search icon removed as requested */}
            {isClient && (
              <>
                <Suspense fallback={<div className="h-10 w-24 bg-muted/20 rounded-md" />}>
                  <HeaderActions />
                </Suspense>
              </>
            )}
          </div>
        </div>
      </header>


      {/* 
        Home Navigation Pills (Mobile Only)
        Replacing the scrolling ticker with discovery pills
      */}

      <PrefetchLikelyRoutes />

      {/* Desktop Ticker Only — hidden on admin, listing tools, and checkout */}
      {isClient && !shouldHideMarketTicker(pathname) && (
        <div className="hidden md:block transition-all duration-300">
          <MarketTicker />
        </div>
      )}

      {/* If pinned, we still need the compact one in the header? 
          The user said 2 tickers flash. Let's just have ONE that moves.
      */}
    </>
  );
}
