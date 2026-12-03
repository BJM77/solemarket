'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Camera, Zap, Loader2 } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { saveCollectionItemAction } from '@/app/actions/collection/collection';
import CollectionItemForm from './CollectionItemForm';

export default function CollectionAddClient() {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  useEffect(() => { if (!isUserLoading && !user) router.replace('/sign-in?redirect=/collection/add'); }, [isUserLoading, user, router]);
  if (isUserLoading || !user) return <div className="py-16 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  const save = async (input: Record<string, unknown>) => {
    const res = await saveCollectionItemAction((await getCurrentUserIdToken()) ?? '', input, undefined, 'manual');
    if (!res.success) throw new Error(res.error);
    toast({ title: 'Saved to My Collection' });
    router.push(`/collection/${res.id}`);
  };

  return (
    <div className="space-y-6" data-testid="collection-add-page">
      <Link href="/collection" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />My Collection</Link>
      <h1 className="text-3xl font-bold tracking-tight font-headline">Add a card</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/sell/autofast?dest=collection" className="rounded-2xl border border-border bg-card p-4 hover:border-primary transition-colors">
          <span className="flex items-center gap-2 font-bold"><Zap className="h-4 w-4 text-primary" />Scan a stack with Autofast</span>
          <span className="block text-sm text-muted-foreground mt-1">Front, flip, back, next card. Each one saves to your collection and AI fills in the details.</span>
        </Link>
        <Link href="/samcam/capture?dest=collection" className="rounded-2xl border border-border bg-card p-4 hover:border-primary transition-colors">
          <span className="flex items-center gap-2 font-bold"><Camera className="h-4 w-4 text-primary" />Scan one card with SamCam</span>
          <span className="block text-sm text-muted-foreground mt-1">Take the photos, check the AI details, then tap Save to My Collection.</span>
        </Link>
      </div>
      <div className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-lg font-bold mb-4">Or add it by hand</h2>
        <CollectionItemForm submitLabel="Save to collection" onSubmit={save} />
      </div>
      <Button variant="ghost" asChild><Link href="/collection">Cancel</Link></Button>
    </div>
  );
}
