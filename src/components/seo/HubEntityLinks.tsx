import Link from 'next/link';
import { getEntityIndex } from '@/lib/seo/card-entities.server';
import { entityPath, qualifyingEntities } from '@/lib/seo/card-entities';

const CHIP = 'inline-block rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary hover:text-primary transition-colors';

/** "Shop by player / set" links for the card hub: only player and set pages that qualify for indexing. */
export default async function HubEntityLinks({ limit = 12 }: { limit?: number }) {
  try {
    const index = await getEntityIndex();
    const players = qualifyingEntities(index.players);
    const sets = qualifyingEntities(index.sets);
    if (!players.length && !sets.length) return null;
    return (
      <div className="container mx-auto px-4 py-6 border-t border-border/50">
        {([['Shop basketball cards by player', '/players', 'All players', players], ['Shop basketball cards by set', '/sets', 'All sets', sets]] as const)
          .filter(([, , , list]) => list.length > 0)
          .map(([heading, href, all, list]) => (
            <nav key={href} aria-label={heading} className="mb-6">
              <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-3">{heading}</p>
              <ul className="flex flex-wrap gap-2">
                {list.slice(0, limit).map((e) => (
                  <li key={e.slug}><Link href={entityPath(e.kind, e.slug)} className={CHIP}>{e.name}</Link></li>
                ))}
                <li><Link href={href} className={CHIP}>{all} →</Link></li>
              </ul>
            </nav>
          ))}
      </div>
    );
  } catch (err) {
    console.error('[hub-entity-links] skipped', err);
    return null;
  }
}
