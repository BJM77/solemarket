import type { Metadata } from 'next';
import { ListTestClient } from '@/components/list-test/ListTestClient';

export const metadata: Metadata = {
  title: 'List Test — Studio Card Listing Lab',
  robots: { index: false, follow: false },
};

export default function ListTestPage() {
  return <ListTestClient />;
}
