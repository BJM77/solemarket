import type { Metadata } from 'next';
import BulkFourUpClient from '@/components/bulk/BulkFourUpClient';

export const metadata: Metadata = {
  title: '4-Up Bulk Grid – scan 4 cards at once · Benched',
  robots: { index: false, follow: false },
};

export default function BulkFourUpPage() {
  return (
    <main className="container mx-auto max-w-4xl px-4 py-6 bg-white">
      <h1 className="text-2xl font-bold mb-1">4-Up Bulk Grid</h1>
      <p className="text-sm text-muted-foreground mb-5">
        The camera opens by itself. Lay out your cards in a grid on your mat, snap the fronts then the backs (or tap Upload), choose the package and price, then tap Review &amp; Live. Best for $2–$20 bulk &amp; bundle cards — use Autofast for high-value singles.
      </p>
      <BulkFourUpClient />
    </main>
  );
}
