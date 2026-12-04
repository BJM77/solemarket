import type { Metadata } from 'next';
import SetDetailClient from '@/components/collection/sets/SetDetailClient';

export const metadata: Metadata = { title: 'Set · Set tracker' };

export default async function CollectionSetPage({ params }: { params: Promise<{ setId: string }> }) {
  const { setId } = await params;
  return <SetDetailClient id={setId} />;
}
