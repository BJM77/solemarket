/**
 * Extra search params for a keyword search on /browse. The main grid hides
 * Pokémon/TCG listings (they live on /pokemon) and coins (on /coins), but a
 * plain keyword search should find them wherever they are listed. Searches
 * scoped to a category or sub-category keep the normal main-site rules.
 */
export function siteWideSearchScope(
  q: string | undefined | null,
  category?: string | null,
  subCategory?: string | null,
): { includePokemon?: true; includeCoins?: true } {
  if (!String(q || '').trim() || category || subCategory) return {};
  return { includePokemon: true, includeCoins: true };
}
