import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getEntityIndex } from '@/lib/seo/card-entities.server';
import { isValidEntitySlug } from '@/lib/seo/card-entities';
import EntityLanding, { entityMetadata } from '@/components/seo/EntityLanding';

interface Props {
  params: Promise<{ slug: string }>;
}

// Rendered on demand from a cached read of live and sold listings, then refreshed every 10 minutes.
export const revalidate = 600;
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  if (!isValidEntitySlug(slug)) return { title: 'Not Found', robots: { index: false } };
  const entity = (await getEntityIndex()).players.get(slug);
  if (!entity) return { title: 'Not Found', robots: { index: false } };
  return entityMetadata(entity);
}

export default async function PlayerPage({ params }: Props) {
  const { slug } = await params;
  if (!isValidEntitySlug(slug)) notFound();
  const index = await getEntityIndex();
  const entity = index.players.get(slug);
  // No live or sold listing names this player: nothing to show.
  if (!entity) notFound();
  return <EntityLanding entity={entity} index={index} />;
}
