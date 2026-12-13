import type { Metadata } from 'next';
import LockStageClient from '@/components/autocard/LockStageClient';

export const metadata: Metadata = {
  title: 'Lock Stage – fixed-booth batch card scanner · Benched',
  robots: { index: false, follow: false },
};

export default function LockStagePage() {
  return (
    <main className="container mx-auto max-w-4xl px-4 py-6 bg-white">
      <h1 className="text-2xl font-bold mb-1">Lock Stage</h1>
      <p className="text-sm text-muted-foreground mb-5">
        Tap Top-Left &amp; Bottom-Right once to lock your photo booth crop box. Scan all Fronts first, flip the stack to scan all Backs, and we&apos;ll pair them automatically — zero edge-detection flicker, robotics-ready.
      </p>
      <LockStageClient />
    </main>
  );
}
