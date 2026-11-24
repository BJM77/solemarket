'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Search, ShoppingCart, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCart } from '@/context/CartContext';
import { UserNav } from '@/components/layout/user-nav';
import { POKEMON_SELL_PATH } from '@/lib/storefront-routing';

/**
 * Links inside the Pokémon storefront use /pokemon/...: they work on benched.au/pokemon
 * and on pokemon.benched.au (where middleware serves /pokemon/... as-is). The sell link
 * is the main site's form with Pokémon preselected.
 */
export const POKEMON_NAV = [
  { label: 'Shop all', href: '/pokemon' },
  { label: 'Graded slabs', href: '/pokemon?gradingCompanies=PSA&gradingCompanies=CGC' },
  { label: 'Charizard', href: '/pokemon?q=Charizard' },
  { label: 'Vintage', href: '/pokemon?q=vintage+WOTC' },
  { label: 'Japanese', href: '/pokemon?q=Japanese' },
  { label: 'Sealed', href: '/pokemon?q=booster+box+sealed' },
  { label: 'Sell cards', href: POKEMON_SELL_PATH },
];

/** Search Pokémon and TCG listings only (the /pokemon grid reads ?q=). */
function SearchBox({ id }: { id: string }) {
  const params = useSearchParams();
  return (
    <form action="/pokemon" method="get" role="search" className="relative w-full max-w-xl">
      <label htmlFor={id} className="sr-only">Search Pokémon and trading cards</label>
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        id={id}
        name="q"
        type="search"
        defaultValue={params.get('q') || ''}
        placeholder="Search Pokémon, Charizard, PSA 10…"
        className="h-10 w-full rounded-full border border-border bg-background pl-9 pr-4 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
      />
    </form>
  );
}

function SearchFallback() {
  return <div className="h-10 w-full max-w-xl rounded-full border border-border bg-background" aria-hidden />;
}

export function PokemonHeader() {
  const { itemCount, setIsCartOpen } = useCart();
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80" data-storefront-header="pokemon">
      <div className="container mx-auto max-w-screen-2xl px-4">
        <div className="flex h-16 items-center gap-3 md:gap-6">
          <Link href="/pokemon" className="flex shrink-0 items-center gap-2" aria-label="Benched Pokémon home">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white">
              <Sparkles className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-lg font-black tracking-tight">
              Benched <span className="text-red-600">Pokémon</span>
            </span>
          </Link>
          <div className="hidden min-w-0 flex-1 lg:flex">
            <Suspense fallback={<SearchFallback />}><SearchBox id="pokemon-search-desktop" /></Suspense>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="relative"
              onClick={() => setIsCartOpen(true)}
              aria-label={`Open cart with ${itemCount} items`}
            >
              <ShoppingCart className="h-5 w-5" />
              {itemCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[10px] font-black text-white">
                  {itemCount}
                </span>
              )}
            </Button>
            <UserNav />
          </div>
        </div>
        <div className="pb-3 lg:hidden">
          <Suspense fallback={<SearchFallback />}><SearchBox id="pokemon-search-mobile" /></Suspense>
        </div>
        <nav aria-label="Benched Pokémon" className="-mx-4 overflow-x-auto px-4 pb-2">
          <ul className="flex min-w-max items-center gap-1 text-sm font-semibold">
            {POKEMON_NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={item.href === POKEMON_SELL_PATH
                    ? 'inline-flex rounded-full bg-red-600 px-3 py-1.5 text-white hover:bg-red-700'
                    : 'inline-flex rounded-full px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground'}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
