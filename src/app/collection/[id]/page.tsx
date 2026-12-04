import type { Metadata } from 'next';
import CollectionItemClient from '@/components/collection/CollectionItemClient';

export const metadata: Metadata = { title: 'Card · My Collection' };

export default async function CollectionItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CollectionItemClient id={id} />;
}
