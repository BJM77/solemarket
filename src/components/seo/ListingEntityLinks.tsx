import Link from 'next/link';
import type { Product } from '@/lib/types';
import { getEntityIndex } from '@/lib/seo/card-entities.server';
import { entityPath, entityQualifies, extractPlayerName, extractSet, isBasketballCard, playerSlug } from '@/lib/seo/card-entities';

const CHIP = 'inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors';

/**
 * Links from a card listing to its player and set pages. Only pages that qualify (enough listings
 * to be indexed) are linked, so listings never point at thin pages. Renders nothing otherwise.
 */
export default async function ListingEntityLinks({ product }: { product: Product }) {
  try {
    if (!isBasketballCard(product)) return null;
    const player = extractPlayerName(product as any);
    const set = extractSet(product as any);
    if (!player && !set) return null;
    const index = await getEntityIndex();
    const playerEntity = player ? index.players.get(playerSlug(player)) : undefined;
    const setEntity = set ? index.sets.get(set.slug) : undefined;
    const links = [playerEntity, setEntity].filter((e) => entityQualifies(e)) as NonNullable<typeof playerEntity>[];
    if (!links.length) return null;
    const hasPlayer = links.some((e) => e.kind === 'player');
    const hasSet = links.some((e) => e.kind === 'set');
    const heading = hasPlayer && hasSet ? 'More from this player and set' : hasPlayer ? 'More from this player' : 'More from this set';
    return (
      <nav aria-label="More from this card" className="container mx-auto px-4 pb-10">
        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-3">{heading}</p>
        <ul className="flex flex-wrap gap-2">
          {links.map((e) => (
            <li key={`${e.kind}-${e.slug}`}>
              <Link href={entityPath(e.kind, e.slug)} className={CHIP}>
                More {e.name} cards
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    );
  } catch (err) {
    console.error('[listing-entity-links] skipped', err);
    return null;
  }
}
