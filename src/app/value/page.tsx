import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { WorthLookupCard } from '@/components/research/WorthLookupCard';

export const metadata: Metadata = {
  title: "What's It Worth? · Benched",
  description: 'Check recent Australian sold prices for basketball sneakers and trading cards, then list in one click.',
};

export default function WorthLookupPage() {
  return (
    <main className="container mx-auto py-10 px-4 space-y-8">
      <div className="max-w-3xl mx-auto">
        <PageHeader
          title="What's It Worth?"
          description="Instant Australian market comps for basketball sneakers and cards — zero sign-in required."
        />
      </div>
      <WorthLookupCard />
    </main>
  );
}
