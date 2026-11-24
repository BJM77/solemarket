import { PokemonHeader } from '@/components/pokemon/PokemonHeader';
import { PokemonFooter } from '@/components/pokemon/PokemonFooter';

/**
 * Benched Pokémon storefront shell (benched.au/pokemon and pokemon.benched.au):
 * its own header, search and footer. The basketball header/footer/bottom nav are
 * hidden for this segment (components/layout/MainSiteOnly). No metadata here:
 * canonicals stay on benched.au/pokemon until the Pokémon storefront launches.
 */
export default function PokemonLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-storefront="pokemon" className="min-h-screen bg-background">
      <PokemonHeader />
      <div className="min-h-[60vh]">{children}</div>
      <PokemonFooter />
    </div>
  );
}
