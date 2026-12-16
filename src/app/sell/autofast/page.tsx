import type { Metadata } from 'next';
import AutofastClient from '@/components/bulk/AutofastClient';

export const metadata: Metadata = { title: 'Autofast – rapid card scanning', robots: { index: false, follow: false } };

export default async function AutofastPage({ searchParams }: { searchParams: Promise<{ dest?: string | string[] }> }) {
  const sp = await searchParams;
  const dest = (Array.isArray(sp?.dest) ? sp.dest[0] : sp?.dest) === 'collection' ? 'collection' : 'listing';
  return (
    <main className="container mx-auto max-w-3xl px-4 py-4 bg-white">
      <h1 className="text-2xl font-bold mb-2">Autofast</h1>
      <AutofastClient initialDest={dest} />
    </main>
  );
}
