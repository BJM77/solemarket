import type { Metadata } from 'next';
import SetsClient from '@/components/collection/sets/SetsClient';

export const metadata: Metadata = { title: 'Set tracker · My Collection' };

export default function CollectionSetsPage() {
  return <SetsClient />;
}
