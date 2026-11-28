'use client';
import { uploadCaptureOriginals, uploadImages } from '@/lib/firebase/storage';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { saveDraftListing } from '@/app/actions/seller/sell';
import { identifyCardForEbay } from '@/ai/flows/identify-card-autocard';
import { buildDraftFields } from '@/lib/autocard/draft';
import { addDraftId } from './draft-store';

export interface BulkDefaults {
  price?: number;
  condition?: string;
  multiCardTier?: 'bronze' | 'silver' | 'gold' | 'platinum' | null;
  storefrontId?: 'basketball' | 'coins' | 'pokemon' | 'seller';
}

/** Downscaled JPEG data URI for AI identification. */
export async function toSmallDataUri(blob: Blob, maxW = 800): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxW / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.85);
}

/**
 * Upload (uploadImages shrinks to a 1600px / 0.8MB WebP), AI-identify and save one card as a DRAFT.
 * AI failure still saves a draft; upload/save failure throws so the queue can retry.
 */
/** Untouched full-res stills (Autofast), uploaded next to the listing images when present. */
export type CardOriginals = { front?: Promise<Blob | null> | Blob | null; back?: Promise<Blob | null> | Blob | null };

export async function createCardDraft(uid: string, front: Blob, back: Blob | null, defaults: BulkDefaults = {}, originals?: CardOriginals): Promise<{ draftId: string; identified: boolean; title: string }> {
  const files = [new File([front], 'card-front.jpg', { type: front.type || 'image/jpeg' })];
  if (back) files.push(new File([back], 'card-back.jpg', { type: back.type || 'image/jpeg' }));
  const identify = async () => {
    try {
      const f = await toSmallDataUri(front);
      const b = back ? await toSmallDataUri(back) : f;
      return await identifyCardForEbay((await getCurrentUserIdToken()) ?? '', f, b);
    } catch (e: any) { return { ok: false as const, error: e?.message || 'Identification failed' }; }
  };
  const uploadWithRetry = async (retries = 2) => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await uploadImages(files, `products/${uid}`);
      } catch (err) {
        if (attempt === retries) throw err;
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    throw new Error('Upload failed after retries');
  };

  // Originals are best effort: they never fail or block the draft (resolves [] on any error).
  const [imageUrls, idRes, captureOriginalUrls] = await Promise.all([
    uploadWithRetry(), identify(),
    originals ? uploadCaptureOriginals(uid, originals) : Promise.resolve([] as string[]),
  ]);
  const fields = buildDraftFields(idRes.ok ? idRes.identity : null);
  if (defaults.price && defaults.price > 0) fields.price = defaults.price;
  if (defaults.condition && !String(fields.gradingCompany || 'Raw').match(/PSA|BGS|CGC|SGC/)) fields.condition = defaults.condition;
  if (defaults.multiCardTier !== undefined) (fields as any).multiCardTier = defaults.multiCardTier;
  if (defaults.storefrontId !== undefined) (fields as any).storefrontId = defaults.storefrontId;
  const draftId = await saveDraftListing((await getCurrentUserIdToken()) ?? '', {
    ...fields, quantity: 1, isReverseBidding: false, autoRepricingEnabled: false, isVault: false, imageUrls,
    ...(captureOriginalUrls.length ? { captureOriginalUrls } : {}),
  } as any);
  addDraftId(draftId);
  return { draftId, identified: idRes.ok, title: fields.title };
}
