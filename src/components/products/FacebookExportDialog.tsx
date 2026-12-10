'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, Facebook, Loader2, Share2, AlertCircle, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  FB_MARKETPLACE_URL,
  FB_MAX_PHOTOS,
  FB_TITLE_MAX,
  buildCopyAll,
  buildFacebookDescription,
  buildFacebookTitle,
  buildZip,
  exportFileName,
  facebookShareUrl,
  formatFacebookPrice,
  listingAbsoluteUrl,
  type ExportListing,
} from '@/lib/facebook-export/helpers';
import { watermarkPhoto } from '@/lib/facebook-export/watermark';

type Photo = { status: 'pending' | 'done' | 'error'; blob?: Blob; previewUrl?: string; error?: string };

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function FacebookExportDialog({ product, open, onOpenChange }: { product: ExportListing; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { toast } = useToast();
  const urls = useMemo(() => (Array.isArray(product.imageUrls) ? product.imageUrls.filter(Boolean) : []), [product.imageUrls]);
  const price = useMemo(() => formatFacebookPrice(product.price), [product.price]);
  const listingUrl = useMemo(() => listingAbsoluteUrl(product), [product]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const photosRef = useRef<Photo[]>([]);

  // Fresh text each time the dialog opens, built from the listing's real fields.
  useEffect(() => {
    if (!open) return;
    setTitle(buildFacebookTitle(product));
    setDescription(buildFacebookDescription(product));
  }, [open, product]);

  // Watermark every photo, one at a time, in the listing's existing order.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const initial: Photo[] = urls.map(() => ({ status: 'pending' }));
    photosRef.current = initial;
    setPhotos(initial);
    (async () => {
      for (let i = 0; i < urls.length; i++) {
        if (cancelled) return;
        let next: Photo;
        try {
          const blob = await watermarkPhoto(urls[i]);
          next = { status: 'done', blob, previewUrl: URL.createObjectURL(blob) };
        } catch (e: any) {
          next = { status: 'error', error: e?.message || 'Could not prepare this photo' };
        }
        if (cancelled) {
          if (next.previewUrl) URL.revokeObjectURL(next.previewUrl);
          return;
        }
        photosRef.current = photosRef.current.map((p, idx) => (idx === i ? next : p));
        setPhotos(photosRef.current);
      }
    })();
    return () => {
      cancelled = true;
      photosRef.current.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
      photosRef.current = [];
    };
  }, [open, urls]);

  const ready = photos.filter((p) => p.status === 'done');
  const working = photos.some((p) => p.status === 'pending');

  const fileFor = useCallback(
    (i: number) => new File([photos[i].blob as Blob], exportFileName(product.title || 'listing', i, urls.length), { type: 'image/jpeg' }),
    [photos, product.title, urls.length],
  );

  useEffect(() => {
    if (working || ready.length === 0 || typeof navigator === 'undefined' || typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') {
      setCanShareFiles(false);
      return;
    }
    try {
      const files = photos.map((p, i) => (p.status === 'done' ? fileFor(i) : null)).filter(Boolean) as File[];
      setCanShareFiles(files.length > 0 && navigator.canShare({ files }));
    } catch {
      setCanShareFiles(false);
    }
  }, [photos, working, ready.length, fileFor]);

  const flashCopied = (key: string) => {
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
  };
  const copy = async (key: string, text: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      flashCopied(key);
      toast({ title: label + ' copied' });
    } else {
      toast({ variant: 'destructive', title: 'Could not copy', description: 'Select the text and copy it by hand.' });
    }
  };

  const downloadAll = () => {
    void (async () => {
      const files: { name: string; data: Uint8Array }[] = [];
      for (let i = 0; i < photos.length; i++) {
        if (photos[i].status !== 'done') continue;
        files.push({ name: exportFileName(product.title || 'listing', i, urls.length), data: new Uint8Array(await (photos[i].blob as Blob).arrayBuffer()) });
      }
      if (!files.length) return;
      saveBlob(new Blob([buildZip(files) as BlobPart], { type: 'application/zip' }), exportFileName(product.title || 'listing', 0, 1).replace(/-01\.jpg$/, '') + '-photos.zip');
    })();
  };

  const sharePhotos = async () => {
    try {
      const files = photos.map((p, i) => (p.status === 'done' ? fileFor(i) : null)).filter(Boolean) as File[];
      await navigator.share({ files, title: buildCopyAll(title, null, '').slice(0, 100) });
    } catch (e: any) {
      if (e?.name !== 'AbortError') toast({ variant: 'destructive', title: 'Sharing failed', description: 'Use Download all instead.' });
    }
  };

  const copyAllText = buildCopyAll(title, price?.copy ?? null, description);

  const CopyBtn = ({ k, text, label }: { k: string; text: string; label: string }) => (
    <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => copy(k, text, label)} data-testid={'fb-copy-' + k}>
      {copied === k ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
      {copied === k ? 'Copied' : 'Copy'}
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-2xl" data-testid="facebook-export-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Facebook className="h-5 w-5 text-blue-600" /> Export to Facebook</DialogTitle>
          <DialogDescription>
            Save the photos, copy the text, then open Facebook Marketplace and paste. Facebook can&apos;t be pre-filled from a link, so this is copy and paste.
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-3" aria-label="Photos">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Photos with the benched.au logo</h3>
            <div className="flex flex-wrap gap-2">
              {canShareFiles && (
                <Button type="button" size="sm" onClick={sharePhotos} className="h-8 gap-1.5" data-testid="fb-share-photos">
                  <Share2 className="h-3.5 w-3.5" /> Share photos
                </Button>
              )}
              <Button type="button" size="sm" variant={canShareFiles ? 'outline' : 'default'} onClick={downloadAll} disabled={ready.length === 0} className="h-8 gap-1.5" data-testid="fb-download-all">
                <Download className="h-3.5 w-3.5" /> Download all (zip)
              </Button>
            </div>
          </div>
          {urls.length === 0 ? (
            <p className="text-sm text-muted-foreground">This listing has no photos.</p>
          ) : (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {photos.map((p, i) => (
                <li key={i} className="relative aspect-square overflow-hidden rounded-lg border bg-muted">
                  {p.status === 'done' && p.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.previewUrl} alt={'Photo ' + (i + 1) + ' with logo'} className="h-full w-full object-cover" />
                  ) : p.status === 'error' ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1 p-1 text-center text-[10px] text-red-600">
                      <AlertCircle className="h-4 w-4" /> Failed
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
                  )}
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[10px] font-bold text-white">{i + 1}</span>
                  {p.status === 'done' && (
                    <button
                      type="button"
                      className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow"
                      onClick={() => saveBlob(p.blob as Blob, exportFileName(product.title || 'listing', i, urls.length))}
                      aria-label={'Download photo ' + (i + 1)}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {urls.length > FB_MAX_PHOTOS && (
            <p className="text-xs text-muted-foreground">Facebook Marketplace takes up to {FB_MAX_PHOTOS} photos, so pick your best {FB_MAX_PHOTOS}.</p>
          )}
          {photos.some((p) => p.status === 'error') && (
            <p className="text-xs text-red-600">Some photos could not be prepared. Reopen this window to retry, or download that photo from the listing.</p>
          )}
          {canShareFiles && <p className="text-xs text-muted-foreground">On your phone, Share photos sends them straight to Facebook or your gallery.</p>}
        </section>

        <section className="space-y-1.5" aria-label="Title">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="fb-title" className="font-bold">Title</Label>
            <CopyBtn k="title" text={title} label="Title" />
          </div>
          <Input id="fb-title" value={title} maxLength={FB_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} data-testid="fb-title" />
          <p className="text-right text-xs text-muted-foreground">{title.length}/{FB_TITLE_MAX}</p>
        </section>

        <section className="space-y-1.5" aria-label="Price">
          <div className="flex items-center justify-between gap-2">
            <Label className="font-bold">Price</Label>
            {price && <CopyBtn k="price" text={price.copy} label="Price" />}
          </div>
          <p className="text-lg font-black" data-testid="fb-price">{price ? price.display : 'No price set'}</p>
        </section>

        <section className="space-y-1.5" aria-label="Description">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="fb-description" className="font-bold">Description</Label>
            <CopyBtn k="description" text={description} label="Description" />
          </div>
          <Textarea id="fb-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={10} className="text-sm" data-testid="fb-description" />
          <p className="text-xs text-muted-foreground">Ends with the link to this listing: {listingUrl}</p>
        </section>

        <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:flex-wrap">
          <Button type="button" variant="secondary" className="gap-1.5" onClick={() => copy('all', copyAllText, 'Title, price and description')} data-testid="fb-copy-all">
            {copied === 'all' ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />} Copy all
          </Button>
          <Button type="button" className="gap-1.5 bg-blue-600 text-white hover:bg-blue-700" onClick={() => window.open(FB_MARKETPLACE_URL, '_blank', 'noopener')} data-testid="fb-open-marketplace">
            <ExternalLink className="h-4 w-4" /> Open Facebook Marketplace
          </Button>
          <Button type="button" variant="outline" className="gap-1.5" onClick={() => window.open(facebookShareUrl(listingUrl), '_blank', 'noopener')} data-testid="fb-share-link">
            <Facebook className="h-4 w-4" /> Share link on Facebook
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
