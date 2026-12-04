import type { Metadata } from 'next';
import CollectionAddClient from '@/components/collection/CollectionAddClient';

export const metadata: Metadata = { title: 'Add a card · My Collection' };

export default function CollectionAddPage() {
  return <CollectionAddClient />;
}
