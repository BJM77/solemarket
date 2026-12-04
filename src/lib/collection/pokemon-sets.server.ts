import 'server-only';
import { unstable_cache } from 'next/cache';
import { pokemonCardsToEntries, type ChecklistEntry, type PokemonSetLite } from '@/lib/collection/sets';

/**
 * Official Pokémon set lists from the free Pokémon TCG API (pokemontcg.io; no key needed,
 * optional POKEMONTCG_API_KEY raises rate limits). Already used for Pokémon price checks.
 */
const API = 'https://api.pokemontcg.io/v2';

function headers(): Record<string, string> {
  const h: Record<string, string> = {};
  if (process.env.POKEMONTCG_API_KEY) h['X-Api-Key'] = process.env.POKEMONTCG_API_KEY;
  return h;
}

async function getJson(url: string): Promise<any> {
  let last: unknown;
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(15_000), cache: 'no-store' });
      if (res.ok) return await res.json();
      last = new Error(`HTTP ${res.status}`);
    } catch (e) { last = e; }
  }
  throw last;
}

/** Every Pokémon set (id, name, series, totals, release date); cached for a day. */
export const getPokemonSets = unstable_cache(
  async (): Promise<PokemonSetLite[]> => {
    const json = await getJson(`${API}/sets?select=id,name,series,printedTotal,total,releaseDate&pageSize=250&orderBy=-releaseDate`);
    return (json?.data || []).map((s: any) => ({
      id: String(s.id), name: String(s.name || ''), series: String(s.series || ''),
      printedTotal: Number(s.printedTotal) || 0, total: Number(s.total) || 0, releaseDate: String(s.releaseDate || ''),
    }));
  },
  ['pokemontcg-sets-v1'],
  { revalidate: 86_400 },
);

/** Full card list for one set (all pages). */
export async function getPokemonSetChecklist(setId: string): Promise<ChecklistEntry[]> {
  if (!/^[a-z0-9.-]{1,20}$/i.test(setId)) throw new Error('Unknown Pokémon set.');
  const cards: any[] = [];
  for (let page = 1; page <= 6; page++) {
    const json = await getJson(`${API}/cards?q=${encodeURIComponent(`set.id:${setId}`)}&select=number,name,rarity&pageSize=250&page=${page}`);
    const data = json?.data || [];
    cards.push(...data);
    if (cards.length >= Number(json?.totalCount || 0) || data.length < 250) break;
  }
  return pokemonCardsToEntries(cards);
}
