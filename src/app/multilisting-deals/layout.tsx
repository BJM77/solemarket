import { pageAlternates } from '@/lib/seo/alternates';
import { Metadata } from 'next';

export const metadata: Metadata = {
  alternates: pageAlternates('/multilisting-deals'),
  title: 'Multi-Listing Bundle Deals',
  description: 'Unlock multi-listing bundle discounts on Benched. Group basketball cards and sneakers from the same seller to save, then pay by PayID or cash.',
};

export default function MultiListingDealsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
