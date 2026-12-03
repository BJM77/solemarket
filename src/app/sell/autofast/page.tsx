import type { Metadata } from 'next';
import AutofastClient from '@/components/bulk/AutofastClient';

export const metadata: Metadata = { title: 'Autofast – rapid card scanning', robots: { index: false, follow: false } };

export default async function AutofastPage({ searchParams }: { searchParams: Promise<{ dest?: string | string[] }> }) {
  const sp = await searchParams;
  const dest = (Array.isArray(sp?.dest) ? sp.dest[0] : sp?.dest) === 'collection' ? 'collection' : 'listing';
  return (
    <main className="container mx-auto max-w-3xl px-4 py-6 bg-white">
      <h1 className="text-2xl font-bold mb-1">Autofast</h1>
      <p className="text-sm text-muted-foreground mb-4">Scan the front, flip, scan the back. Each card saves automatically (as a draft listing, or to My Collection) and the camera moves on to the next one. AI fills the details in the background.</p>
      <AutofastClient initialDest={dest} />
    </main>
  );
}
