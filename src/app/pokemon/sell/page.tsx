import { Suspense } from 'react';
import type { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';
import { Loader2 } from 'lucide-react';
import { PokemonListingForm } from '@/components/pokemon/PokemonListingForm';

export const metadata: Metadata = {
  title: 'Sell Pokémon & trading cards',
  description: 'List Pokémon, Magic, Yu-Gi-Oh and One Piece cards, graded slabs and sealed product on Benched Pokémon. Buyers pay you directly by PayID or cash on pickup.',
  alternates: pageAlternates('/pokemon/sell'),
  robots: { index: false, follow: true },
};

export default function PokemonSellPage() {
  return (
    <div className="container mx-auto px-4 py-6 sm:py-10">
      <Suspense fallback={<div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-red-600" /></div>}>
        <PokemonListingForm />
      </Suspense>
    </div>
  );
}
