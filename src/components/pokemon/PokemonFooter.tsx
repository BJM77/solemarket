import Link from 'next/link';
import { STOREFRONTS } from '@/config/storefronts';
import { POKEMON_SELL_PATH } from '@/lib/storefront-routing';

const MAIN = STOREFRONTS.basketball.origin;

const COLUMNS = [
  {
    title: 'Shop',
    links: [
      { label: 'All Pokémon & TCG', href: '/pokemon' },
      { label: 'Graded slabs', href: '/pokemon?gradingCompanies=PSA&gradingCompanies=CGC' },
      { label: 'Sealed product', href: '/pokemon?q=booster+box+sealed' },
      { label: 'Japanese cards', href: '/pokemon?q=Japanese' },
    ],
  },
  {
    title: 'Sell',
    links: [
      { label: 'List a Pokémon card', href: POKEMON_SELL_PATH },
      { label: 'Your listings', href: '/sell/listings' },
    ],
  },
  {
    title: 'Help',
    links: [
      { label: 'Help centre', href: '/help' },
      { label: 'Safety tips', href: '/safety-tips' },
      { label: 'Contact', href: '/contact' },
      { label: 'Terms', href: '/terms' },
      { label: 'Privacy', href: '/privacy' },
    ],
  },
];

export function PokemonFooter() {
  return (
    <footer className="mt-16 border-t border-border bg-slate-950 text-slate-300" data-storefront-footer="pokemon">
      <div className="container mx-auto grid max-w-screen-2xl grid-cols-2 gap-8 px-4 py-12 md:grid-cols-4">
        <div className="col-span-2 md:col-span-1">
          <p className="text-lg font-black text-white">Benched <span className="text-red-500">Pokémon</span></p>
          <p className="mt-3 max-w-xs text-sm text-slate-400">
            Pokémon and trading cards from Australian collectors. Buyers pay sellers directly by PayID or cash on pickup.
          </p>
          <p className="mt-3 max-w-xs text-xs text-slate-500">
            Listings are written by sellers. Benched does not grade or authenticate cards, so check photos, slab cert
            numbers and the description, and message the seller before you buy.
          </p>
          <p className="mt-3 text-xs">
            <a href={MAIN} className="text-slate-400 underline hover:text-red-400">Basketball cards &amp; sneakers on Benched</a>
          </p>
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title}>
            <p className="mb-3 text-sm font-bold uppercase tracking-wider text-white">{col.title}</p>
            <ul className="space-y-2 text-sm">
              {col.links.map((l) => (
                <li key={l.href}><Link href={l.href} className="hover:text-red-400">{l.label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-800 py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Benched Pokémon, part of Benched (Australia).
      </div>
    </footer>
  );
}
