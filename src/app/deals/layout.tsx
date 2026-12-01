import type { Metadata } from 'next';
import { pageAlternates } from '@/lib/seo/alternates';
import { pageOpenGraph } from '@/lib/seo/og';

const title = 'Latest Deals on Cards & Sneakers';
const description = 'The newest basketball card and sneaker listings from Australian sellers on Benched. Pay the seller directly by PayID or cash on pickup.';

export const metadata: Metadata = {
  title,
  description,
  alternates: pageAlternates('/deals'),
  openGraph: pageOpenGraph({ title, description, path: '/deals' }),
};

export default function DealsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
