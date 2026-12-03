'use client';
/**
 * Capture -> My Collection: the same upload + AI auto-fill pipeline Autofast uses for drafts
 * (lib/bulk/process-card), but it saves a private collection record instead of a listing.
 * Photos go to the owner's own products/{uid}/collection/ folder (allowed by storage.rules).
 */
import { uploadCaptureOriginals, uploadImages } from '@/lib/firebase/storage';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { identifyCardForEbay } from '@/ai/flows/identify-card-autocard';
import { saveCollectionItemAction } from '@/app/actions/collection/collection';
import { toSmallDataUri, type CardOriginals } from '@/lib/bulk/process-card';
import { identityToCollectionFields, type CollectionItemFields } from './item';

export async function uploadCollectionPhotos(uid: string, files: (File | Blob)[], retries = 2): Promise<string[]> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await uploadImages(files, `products/${uid}/collection`);
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw new Error('Upload failed after retries');
}

/** AI auto-fill from front (+ back) photos. Never throws: returns {} when the AI can't read the card. */
export async function autoFillFromPhotos(front: Blob, back: Blob | null): Promise<{ fields: Partial<CollectionItemFields>; ok: boolean; error?: string }> {
  try {
    const f = await toSmallDataUri(front);
    const b = back ? await toSmallDataUri(back) : f;
    const res = await identifyCardForEbay((await getCurrentUserIdToken()) ?? '', f, b);
    if (!res.ok) return { fields: {}, ok: false, error: res.error };
    return { fields: identityToCollectionFields(res.identity), ok: true };
  } catch (e: any) {
    return { fields: {}, ok: false, error: e?.message || 'AI auto-fill failed.' };
  }
}

/** Autofast "Save to: Collection": upload, AI-identify and save one card to the owner's collection. */
export async function createCollectionItemFromCapture(uid: string, front: Blob, back: Blob | null, originals?: CardOriginals): Promise<{ itemId: string; identified: boolean; title: string }> {
  // Front first, then back: same order and labels as Autofast drafts.
  const files = [new File([front], 'card-front.jpg', { type: front.type || 'image/jpeg' })];
  if (back) files.push(new File([back], 'card-back.jpg', { type: back.type || 'image/jpeg' }));
  const [urls, ai, captureOriginalUrls] = await Promise.all([
    uploadCollectionPhotos(uid, files),
    autoFillFromPhotos(front, back),
    originals ? uploadCaptureOriginals(uid, originals) : Promise.resolve([] as string[]),
  ]);
  const res = await saveCollectionItemAction((await getCurrentUserIdToken()) ?? '', {
    ...ai.fields,
    frontImageUrl: urls[0] || '',
    backImageUrl: urls[1] || '',
    captureOriginalUrls,
  }, undefined, 'autofast');
  if (!res.success) throw new Error(res.error);
  return { itemId: res.id, identified: ai.ok, title: ai.fields.title || 'Card' };
}
