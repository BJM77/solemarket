'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useUser } from '@/firebase';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { uploadImages } from '@/lib/firebase/storage';
import { getDraftListing, saveDraftListing, publishListing } from '@/app/actions/seller/sell';
import { handleStaleDeploy } from '@/lib/stale-deploy';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { BundleTierPicker } from '@/components/sell/BundleTierPicker';
import { ListingPhotosField } from '@/components/sell/ListingPhotosField';
import { slugify } from '@/lib/utils/url';
import { listingPhotoFields, localFiles, photosFromUrls, revokePhotoPreview, type ListingPhoto } from '@/lib/images/listing-photos';
import {
  buildTcgListingData,
  EMPTY_TCG_FORM,
  suggestTcgTitle,
  tcgFormValuesFromListing,
  TCG_CATEGORY,
  TCG_EDITIONS,
  TCG_GAMES,
  TCG_GRADERS,
  TCG_LANGUAGES,
  TCG_RARITIES,
  TCG_RAW_CONDITIONS,
  TCG_SEALED_TYPES,
  type TcgFormValues,
  type TcgKind,
} from '@/lib/pokemon/listing-form';
import { POKEMON_SELL_PATH } from '@/lib/storefront-routing';

const MAX_PHOTOS = 8;

const KINDS: { id: TcgKind; label: string; sub: string }[] = [
  { id: 'single', label: 'Single card', sub: 'Raw (ungraded)' },
  { id: 'graded', label: 'Graded slab', sub: 'PSA, CGC, BGS, TAG…' },
  { id: 'sealed', label: 'Sealed product', sub: 'Box, ETB, pack, tin' },
];

const selectClass = 'h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500';
const chip = (on: boolean) =>
  `rounded-2xl border px-3 py-2.5 text-left text-sm transition ${on ? 'border-red-600 bg-red-50 ring-2 ring-red-600/25 dark:bg-red-950/30' : 'border-border hover:border-red-400'}`;

/** Benched Pokémon sell form: TCG fields, publishes to the Pokémon storefront only. */
export function PokemonListingForm() {
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get('edit');
  const { user, isUserLoading } = useUser();
  const { toast } = useToast();

  const [values, setValues] = useState<TcgFormValues>(() => ({
    ...EMPTY_TCG_FORM,
    game: (TCG_GAMES.find((g) => g.id === params.get('game'))?.id) ?? EMPTY_TCG_FORM.game,
  }));
  const [photos, setPhotosState] = useState<ListingPhoto[]>([]);
  const photosRef = useRef<ListingPhoto[]>([]);
  const [busy, setBusy] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof TcgFormValues>(key: K, v: TcgFormValues[K]) => setValues((prev) => ({ ...prev, [key]: v }));
  const updatePhotos = useCallback((update: (prev: ListingPhoto[]) => ListingPhoto[]) => {
    const next = update(photosRef.current);
    if (next === photosRef.current) return;
    photosRef.current = next;
    setPhotosState(next);
  }, []);

  // Free blob: previews when leaving the page.
  useEffect(() => () => { photosRef.current.forEach(revokePhotoPreview); }, []);

  // Editing an existing TCG listing.
  useEffect(() => {
    if (!editId || !user) return;
    let cancelled = false;
    (async () => {
      try {
        setBusy('Loading listing…');
        const data = await getDraftListing(editId, (await getCurrentUserIdToken()) ?? '');
        if (cancelled || !data) return;
        setValues(tcgFormValuesFromListing(data));
        updatePhotos(() => photosFromUrls(data.imageUrls, data.imageFocalPoints));
      } catch (e: any) {
        toast({ title: "Couldn't load that listing", description: e?.message, variant: 'destructive' });
      } finally {
        if (!cancelled) setBusy('');
      }
    })();
    return () => { cancelled = true; };
  }, [editId, user, toast, updatePhotos]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, errors: errs } = buildTcgListingData(values);
    if (photos.length === 0) errs.photos = 'Add at least one photo.';
    setErrors(errs);
    if (Object.keys(errs).length || !data) {
      toast({ title: 'Please check the highlighted fields', variant: 'destructive' });
      const first = document.querySelector('[data-field-error="true"]');
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!user) {
      toast({ title: 'Please sign in to list', variant: 'destructive' });
      return;
    }
    try {
      setBusy('Uploading photos…');
      const current = photosRef.current;
      const files = localFiles(current);
      const uploaded = files.length ? await uploadImages(files, `products/${user.uid}`) : [];
      const photoFields = listingPhotoFields(current, uploaded);
      if (!photoFields.imageUrls.length) throw new Error('Upload failed. Please re-select your photos.');
      setBusy('Publishing…');
      const token = (await getCurrentUserIdToken()) ?? '';
      const id = await saveDraftListing(token, { ...data, ...photoFields } as any, editId || undefined);
      await publishListing(id, token);
      toast({ title: 'Listed!', description: `"${data.title}" is live on Benched Pokémon.` });
      router.refresh();
      router.push(`/pokemon/${slugify(data.title)}/${id}`);
    } catch (err: any) {
      if (handleStaleDeploy(err)) return;
      toast({ title: "Couldn't publish your listing", description: err?.message || 'Please try again.', variant: 'destructive' });
    } finally {
      setBusy('');
    }
  };

  if (isUserLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-red-600" /></div>;
  }
  if (!user) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <p className="mb-4 text-lg font-semibold">Sign in to list a Pokémon or trading card.</p>
        <Link href={`/sign-in?redirect=${encodeURIComponent(POKEMON_SELL_PATH)}`} className="inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white">Sign in</Link>
      </div>
    );
  }

  const err = (k: string) => (errors[k] ? <p className="mt-1 text-xs font-medium text-destructive" data-field-error="true">{errors[k]}</p> : null);
  const kind = values.kind;
  const isPokemon = values.game === 'pokemon';
  const autoTitle = suggestTcgTitle(values);

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-8 pb-10" noValidate data-testid="pokemon-listing-form">
      <div>
        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">{editId ? 'Edit your listing' : 'List a Pokémon or TCG card'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your listing appears on Benched Pokémon only. Buyers pay you directly by PayID, or cash on pickup if you offer it.</p>
      </div>

      <section className="space-y-3">
        <Label>Game</Label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Game">
          {TCG_GAMES.map((g) => (
            <button key={g.id} type="button" aria-pressed={values.game === g.id} onClick={() => set('game', g.id)} className={`${chip(values.game === g.id)} py-2 font-bold`}>
              {g.label}
            </button>
          ))}
        </div>
        {values.game === 'other' && (
          <div>
            <Label htmlFor="tcg-other-game">Which game?</Label>
            <Input id="tcg-other-game" value={values.otherGame} onChange={(e) => set('otherGame', e.target.value)} placeholder="e.g. Lorcana, Digimon, Flesh and Blood" />
            {err('otherGame')}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <Label>What are you selling?</Label>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="What are you selling?">
          {KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => set('kind', k.id)} className={chip(kind === k.id)}>
              <span className="block font-bold">{k.label}</span>
              <span className="block text-[11px] text-muted-foreground">{k.sub}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <Label>Photos ({photos.length}/{MAX_PHOTOS})</Label>
        <ListingPhotosField
          photos={photos}
          onChange={updatePhotos}
          max={MAX_PHOTOS}
          frame="card"
          testIdPrefix="tcg"
          hint={kind === 'sealed'
            ? 'Show the front, back and seals or shrink wrap. Plain background, good light.'
            : kind === 'graded'
              ? 'Show the front and back of the slab, with the label and cert number readable.'
              : 'Show the front and back, plus close-ups of corners, edges or any wear.'}
          error={errors.photos}
        />
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="tcg-name">{kind === 'sealed' ? 'Product name (optional)' : isPokemon ? 'Card or Pokémon name' : 'Card name'}</Label>
          <Input id="tcg-name" value={values.cardName} onChange={(e) => set('cardName', e.target.value)} placeholder={kind === 'sealed' ? 'e.g. Prismatic Evolutions' : isPokemon ? 'e.g. Charizard ex' : 'e.g. Black Lotus'} />
          {err('cardName')}
        </div>
        <div>
          <Label htmlFor="tcg-set">Set / expansion{kind === 'sealed' ? '' : ' (optional)'}</Label>
          <Input id="tcg-set" value={values.setName} onChange={(e) => set('setName', e.target.value)} placeholder={isPokemon ? 'e.g. Scarlet & Violet 151' : 'e.g. Alpha'} />
          {err('setName')}
        </div>
        {kind === 'sealed' ? (
          <div>
            <Label htmlFor="tcg-sealed">Product type</Label>
            <select id="tcg-sealed" className={selectClass} value={values.sealedType} onChange={(e) => set('sealedType', e.target.value)}>
              {TCG_SEALED_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            {err('sealedType')}
          </div>
        ) : (
          <div>
            <Label htmlFor="tcg-number">Card number (optional)</Label>
            <Input id="tcg-number" value={values.cardNumber} onChange={(e) => set('cardNumber', e.target.value)} placeholder="e.g. 199/165" />
          </div>
        )}
        <div>
          <Label htmlFor="tcg-language">Language</Label>
          <select id="tcg-language" className={selectClass} value={values.language} onChange={(e) => set('language', e.target.value)}>
            {TCG_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        {kind !== 'sealed' && (
          <>
            <div>
              <Label htmlFor="tcg-rarity">Rarity / variant (optional)</Label>
              <select id="tcg-rarity" className={selectClass} value={values.rarity} onChange={(e) => set('rarity', e.target.value)}>
                <option value="">Not sure / skip</option>
                {TCG_RARITIES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="tcg-edition">Edition</Label>
              <select id="tcg-edition" className={selectClass} value={values.edition} onChange={(e) => set('edition', e.target.value)}>
                {TCG_EDITIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          </>
        )}
        <div>
          <Label htmlFor="tcg-year">Year (optional)</Label>
          <Input id="tcg-year" inputMode="numeric" value={values.year} onChange={(e) => set('year', e.target.value)} placeholder="e.g. 1999" />
          {err('year')}
        </div>
        {kind === 'single' && (
          <div>
            <Label htmlFor="tcg-condition">Condition</Label>
            <select id="tcg-condition" className={selectClass} value={values.condition} onChange={(e) => set('condition', e.target.value)}>
              {TCG_RAW_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {err('condition')}
          </div>
        )}
        {kind === 'graded' && (
          <>
            <div>
              <Label htmlFor="tcg-grader">Grading company</Label>
              <select id="tcg-grader" className={selectClass} value={values.gradingCompany} onChange={(e) => set('gradingCompany', e.target.value)}>
                {TCG_GRADERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              {err('gradingCompany')}
            </div>
            <div>
              <Label htmlFor="tcg-grade">Grade</Label>
              <Input id="tcg-grade" value={values.grade} onChange={(e) => set('grade', e.target.value)} placeholder="e.g. 10, 9.5 Gem Mint" />
              {err('grade')}
            </div>
            <div>
              <Label htmlFor="tcg-cert">Cert number (optional)</Label>
              <Input id="tcg-cert" inputMode="numeric" value={values.certNumber} onChange={(e) => set('certNumber', e.target.value)} placeholder="Printed on the slab label" />
            </div>
          </>
        )}
        <div className="sm:col-span-2">
          <Label htmlFor="tcg-title">Listing title</Label>
          <Input id="tcg-title" value={values.title} maxLength={140} onChange={(e) => set('title', e.target.value)} placeholder={autoTitle || 'Built from the details above'} />
          <p className="mt-1 text-[11px] text-muted-foreground">
            {values.title ? 'Clear this to use the title built from your details.' : autoTitle ? <>Leave blank to use: <span className="font-semibold text-foreground">{autoTitle}</span></> : 'Leave blank and we’ll build it from your details.'}
          </p>
          {err('title')}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="tcg-price">Price (AUD)</Label>
          <Input id="tcg-price" inputMode="decimal" value={values.price} onChange={(e) => set('price', e.target.value)} placeholder="e.g. 120" />
          {err('price')}
        </div>
        <div>
          <Label htmlFor="tcg-qty">Quantity</Label>
          <Input id="tcg-qty" inputMode="numeric" value={values.quantity} onChange={(e) => set('quantity', e.target.value)} />
          {err('quantity')}
        </div>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Switch id="tcg-offers" checked={values.isNegotiable} onCheckedChange={(v) => set('isNegotiable', v)} />
          <Label htmlFor="tcg-offers">Accept offers</Label>
        </div>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Switch id="tcg-pickup" checked={values.allowLocalPickup} onCheckedChange={(v) => set('allowLocalPickup', v)} />
          <Label htmlFor="tcg-pickup">Offer local pickup (cash on pickup)</Label>
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">Postage is added at checkout using Benched&apos;s standard rates. Buyers pay you directly by PayID, or cash on pickup if you offer it.</p>
        <div className="sm:col-span-2">
          <BundleTierPicker category={TCG_CATEGORY} value={values.multiCardTier ?? null} onChange={(v) => set('multiCardTier', v)} />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="tcg-desc">Description</Label>
          <Textarea id="tcg-desc" rows={5} value={values.description} onChange={(e) => set('description', e.target.value)} placeholder="Anything a buyer should know: centering, whitening, scratches, how you'll post it (sleeve, toploader, team bag)." />
        </div>
      </section>

      <div className="sticky bottom-0 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <Button type="submit" size="lg" disabled={!!busy} className="w-full bg-red-600 text-white hover:bg-red-700">
          {busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{busy}</> : editId ? 'Save and publish' : 'Publish listing'}
        </Button>
      </div>
    </form>
  );
}
