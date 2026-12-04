import type { Metadata } from 'next';
import { getEntityIndex } from '@/lib/seo/card-entities.server';
import { qualifyingEntities } from '@/lib/seo/card-entities';
import EntityDirectory, { directoryMetadata } from '@/components/seo/EntityDirectory';

// Read at request time (not at build, when listings aren't available) and cached by the CDN via next.config headers.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return directoryMetadata('player', qualifyingEntities((await getEntityIndex()).players).length);
}

export default async function PlayersPage() {
  const entities = qualifyingEntities((await getEntityIndex()).players);
  return <EntityDirectory kind="player" entities={entities} />;
}
