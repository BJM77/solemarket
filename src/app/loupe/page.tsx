import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import StandaloneLoupeClient from '@/components/autocard/StandaloneLoupeClient';

export const metadata: Metadata = {
  title: 'Card Loupe · Quick Centering & Corner Check · Benched',
  description:
    'Check trading card centering and inspect all 4 corners on your phone at card shows and events — 100% on-device, zero sign-in required.',
};

export default function CardLoupePage() {
  return (
    <main className="container mx-auto py-8 px-4 space-y-6">
      <div className="max-w-xl mx-auto">
        <PageHeader
          title="Card Loupe"
          description="Instant on-device centering & 4-corner check for card shows and trades."
        />
      </div>
      <StandaloneLoupeClient />
    </main>
  );
}
