'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, RefreshCw, Ruler, Tag, Trash2, Pencil } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  checkCollectionValueAction, deleteCollectionItemAction, getCollectionItemAction,
  markCollectionItemForSaleAction, saveCollectionItemAction, setCollectionItemStatusAction,
} from '@/app/actions/collection/collection';
import type { CollectionItem } from '@/lib/collection/item';
import CollectionItemForm from './CollectionItemForm';
import ValueSparkline from './ValueSparkline';
import { money, STATUS_LABEL } from './format';

const CenteringTool = dynamic(() => import('@/components/autocard/CenteringTool'), { ssr: false });

export default function CollectionItemClient({ id }: { id: string }) {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [item, setItem] = useState<CollectionItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [measuringCentering, setMeasuringCentering] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => { if (!isUserLoading && !user) router.replace(`/sign-in?redirect=/collection/${id}`); }, [isUserLoading, user, router, id]);

  const load = useCallback(async () => {
    const res = await getCollectionItemAction((await getCurrentUserIdToken()) ?? '', id);
    if (res.success) { setItem(res.item); setError(null); } else setError(res.error);
  }, [id]);
  useEffect(() => { if (user) load(); }, [user, load]);

  const token = async () => (await getCurrentUserIdToken()) ?? '';

  const checkValue = async () => {
    if (!item) return;
    setBusy('value');
    try {
      const res = await checkCollectionValueAction(await token(), item.id);
      if (!res.success) { toast({ title: 'Could not check value', description: res.error, variant: 'destructive' }); return; }
      setItem({ ...item, lastValue: res.point, valueHistory: res.valueHistory });
    } finally { setBusy(null); }
  };

  const sell = async () => {
    if (!item) return;
    setBusy('sell');
    try {
      const res = await markCollectionItemForSaleAction(await token(), item.id);
      if (!res.success) { toast({ title: 'Could not start the listing', description: res.error, variant: 'destructive' }); return; }
      router.push(`/sell/create?edit=${res.listingId}`);
    } finally { setBusy(null); }
  };

  const setStatus = async (status: 'owned' | 'sold') => {
    if (!item) return;
    setBusy('status');
    try {
      const res = await setCollectionItemStatusAction(await token(), item.id, status);
      if (!res.success) { toast({ title: 'Could not update', description: res.error, variant: 'destructive' }); return; }
      setItem({ ...item, status });
    } finally { setBusy(null); }
  };

  const remove = async () => {
    if (!item || !window.confirm('Remove this card from your collection? Any listing made from it stays as it is.')) return;
    setBusy('delete');
    try {
      const res = await deleteCollectionItemAction(await token(), item.id);
      if (!res.success) { toast({ title: 'Could not remove', description: res.error, variant: 'destructive' }); return; }
      router.push('/collection');
    } finally { setBusy(null); }
  };

  const save = async (input: Record<string, unknown>) => {
    if (!item) return;
    const res = await saveCollectionItemAction(await token(), input, item.id);
    if (!res.success) throw new Error(res.error);
    toast({ title: 'Saved' });
    setEditing(false);
    await load();
  };

  if (error) return (
    <div className="space-y-4">
      <Link href="/collection" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />My Collection</Link>
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert">{error}</div>
    </div>
  );
  if (!item) return <div className="py-16 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  const details: [string, string | number | null | undefined][] = [
    ['Player', item.player], ['Year', item.year], ['Brand', item.brand], ['Set', item.set], ['Number', item.cardNumber ? `#${item.cardNumber}` : ''],
    ['Parallel', item.parallel], ['Grade', item.gradingCompany !== 'Raw' && item.grade ? `${item.gradingCompany} ${item.grade}` : 'Raw'],
    ['Condition', item.condition], ['Category', item.subCategory || item.category], ['Quantity', item.quantity],
    ['Paid', item.purchasePrice != null ? money(item.purchasePrice) : ''], ['Bought', item.purchaseDate],
  ];

  return (
    <div className="space-y-6" data-testid="collection-item-page">
      <Link href="/collection" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />My Collection</Link>
      {editing ? (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between"><h1 className="text-2xl font-bold font-headline">Edit card</h1><Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div>
          <CollectionItemForm initial={item} submitLabel="Save changes" onSubmit={save} />
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="grid grid-cols-2 gap-3">
            {[['Front', item.frontImageUrl], ['Back', item.backImageUrl]].map(([label, url]) => (
              <figure key={label} className="space-y-1">
                {url ? <img src={url} alt={`${label} of ${item.title}`} className="w-full aspect-[5/7] rounded-xl object-cover bg-muted border border-border" />
                  : <div className="w-full aspect-[5/7] rounded-xl bg-muted flex items-center justify-center text-xs text-muted-foreground">No photo</div>}
                <figcaption className="text-xs text-muted-foreground text-center">{label}</figcaption>
              </figure>
            ))}
          </div>
          <div className="space-y-5">
            <div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                <Badge variant="secondary">{STATUS_LABEL[item.status]}</Badge>
                {item.tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
              </div>
              <h1 className="text-2xl font-bold font-headline leading-tight">{item.title}</h1>
            </div>

            <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Estimated value</span>
                  <span className="text-2xl font-black text-primary" data-testid="collection-item-value">{item.lastValue?.mid != null ? money(item.lastValue.mid) : 'Not checked yet'}</span>
                  {item.lastValue && (
                    <span className="block text-xs text-muted-foreground">
                      {item.lastValue.low != null && item.lastValue.high != null ? `Range ${money(item.lastValue.low)} – ${money(item.lastValue.high)} · ` : ''}
                      {item.lastValue.sampleSize ?? 0} sales · checked {new Date(item.lastValue.date).toLocaleDateString('en-AU')}
                    </span>
                  )}
                </div>
                <ValueSparkline history={item.valueHistory} />
              </div>
              <Button type="button" variant="outline" size="sm" onClick={checkValue} disabled={busy === 'value' || item.status === 'sold'} data-testid="collection-check-value">
                {busy === 'value' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}Check value
              </Button>
              {item.valueHistory.length > 1 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted-foreground">Value history ({item.valueHistory.length})</summary>
                  <ul className="mt-2 space-y-0.5">
                    {[...item.valueHistory].reverse().map((p) => (
                      <li key={p.date} className="flex justify-between gap-2"><span>{new Date(p.date).toLocaleDateString('en-AU')}</span><span>{money(p.mid)} <span className="text-muted-foreground">({money(p.low)} – {money(p.high)})</span></span></li>
                    ))}
                  </ul>
                </details>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {details.filter(([, v]) => v !== '' && v != null).map(([k, v]) => (
                <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
              ))}
            </dl>
            {item.notes && <div className="text-sm"><span className="block text-xs text-muted-foreground">Notes</span><p className="whitespace-pre-wrap">{item.notes}</p></div>}

            <div className="flex flex-wrap gap-2 pt-2">
              {item.status === 'owned' && (
                <Button type="button" className="text-slate-900 font-semibold" onClick={sell} disabled={busy === 'sell'} data-testid="collection-sell">
                  {busy === 'sell' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Tag className="h-4 w-4 mr-1.5" />}Mark for sale
                </Button>
              )}
              {item.status === 'for-sale' && item.listingId && (
                <Button asChild className="text-slate-900 font-semibold"><Link href={`/sell/create?edit=${item.listingId}`}>Open listing</Link></Button>
              )}
              {item.status !== 'sold' && <Button type="button" variant="outline" onClick={() => setStatus('sold')} disabled={busy === 'status'}>Mark sold</Button>}
              {item.status !== 'owned' && <Button type="button" variant="outline" onClick={() => setStatus('owned')} disabled={busy === 'status'}>Back to owned</Button>}
              <Button type="button" variant="outline" onClick={() => setEditing(true)} data-testid="collection-edit"><Pencil className="h-4 w-4 mr-1.5" />Edit</Button>
              {item.frontImageUrl && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMeasuringCentering((v) => !v)}
                  data-testid="collection-measure-centering"
                >
                  <Ruler className="h-4 w-4 mr-1.5" />
                  {measuringCentering ? 'Hide centering' : 'Measure centering'}
                </Button>
              )}
              <Button type="button" variant="ghost" className="text-destructive" onClick={remove} disabled={busy === 'delete'}><Trash2 className="h-4 w-4 mr-1.5" />Remove</Button>
            </div>
          </div>
        </div>
      )}
      {measuringCentering && item.frontImageUrl && !editing && (
        <CenteringTool
          imageUrl={item.frontImageUrl}
          cardTitle={item.title}
          onClose={() => setMeasuringCentering(false)}
        />
      )}
    </div>
  );
}
