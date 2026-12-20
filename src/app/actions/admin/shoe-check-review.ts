'use server';

import { z } from 'zod';
import { ai } from '@/ai/genkit';
import { AI_CONFIG } from '@/config/ai';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';

const AdminShoeCheckSchema = z.object({
  conditionScore: z.number().min(0).max(10).describe('Overall sneaker condition score from 0 to 10 (half-points allowed)'),
  conditionLabel: z.string().describe('Short condition band: Deadstock (DS), VNDS, Gently Worn, Moderate Wear, or Heavy Wear'),
  authenticityRisk: z.enum(['low', 'medium', 'high']).describe('Visual replica/counterfeit risk level based on the provided photos'),
  authenticitySummary: z.string().describe('Brief overall authenticity pre-check summary'),
  conditionBreakdown: z.object({
    uppers: z.string().describe('Condition of leather, suede, mesh, knit, scuffs, or stains'),
    creasing: z.string().describe('Toebox and vamp creasing assessment'),
    midsoleOutsole: z.string().describe('Midsole yellowing/paint chips, outsole tread wear, star loss, or heel drag'),
    interiorHeel: z.string().describe('Sockliner pilling, insole logo wear, heel collar condition'),
  }),
  redFlags: z.array(z.string()).describe('Specific visual areas that may indicate a replica/copy (stitching flaws, logo/Swoosh/Jumpman shape or placement, toebox/heel silhouette, glue stains, size-tag font/spacing, box label mismatch); empty array if none spotted'),
  missingPhotos: z.array(z.string()).describe('Important verification angles not shown in the listing (e.g. inside size tag, insole stitching, heel tab close-up, box label)'),
  recommendation: z.string().describe('Actionable advice for the super admin (approve, request specific close-up photos, or hold for manual review)'),
});

export type AdminShoeCheckResult = z.infer<typeof AdminShoeCheckSchema>;

async function fetchImageAsDataUri(url: string): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid image URL protocol');
  }
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Failed to fetch image (${res.status})`);
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${contentType};base64,${buf.toString('base64')}`;
}

export async function runAdminShoeCheckAction(
  idToken: string,
  params: { productId?: string; imageUrls: string[]; title?: string; brand?: string }
): Promise<{ success: true; data: AdminShoeCheckResult } | { success: false; error: string }> {
  try {
    await requireAdminAction(idToken);

    const urls = (params.imageUrls || []).filter(Boolean).slice(0, 6);
    if (urls.length === 0) {
      return { success: false, error: 'No photos available for this shoe listing.' };
    }

    const dataUris = (
      await Promise.all(urls.map((u) => fetchImageAsDataUri(u).catch(() => null)))
    ).filter((u): u is string => Boolean(u));

    if (dataUris.length === 0) {
      return { success: false, error: 'Could not load listing images for inspection.' };
    }

    const promptParts: any[] = [
      {
        text: `You are an expert sneaker authenticator and condition inspector performing a strict visual pre-check for a marketplace super admin.
Listing title: ${params.title || 'Basketball Sneaker'}
Brand: ${params.brand || 'Unknown'}
Photos provided: ${dataUris.length}

Inspect the raw high-resolution photos carefully for BOTH condition AND potential replica/copy red flags:
1. **Condition Score (0-10)** and conditionLabel (Deadstock (DS), VNDS, Gently Worn, Moderate Wear, Heavy Wear), plus conditionBreakdown (uppers, creasing, midsoleOutsole, interiorHeel).
2. **Authenticity Red-Flag Check**: Look closely at stitching consistency, Swoosh/Jumpman/logo shape & placement, toebox & heel silhouette, midsole paint lines, glue stains, inside size-tag font/spacing, and box label if shown. List any suspicious areas in **redFlags** and set **authenticityRisk** ('low', 'medium', or 'high').
3. **Missing Verification Photos**: List key angles missing from the listing (e.g. inside size tag, footbed stitching, heel logo, outsole, box label) in **missingPhotos**.
4. **Recommendation**: Clear next step for the super admin.`,
      },
    ];

    dataUris.forEach((uri, idx) => {
      promptParts.push({ text: `Photo ${idx + 1}:` });
      promptParts.push({ media: { url: uri } });
    });

    const { output } = await ai.generate({
      model: AI_CONFIG.DEFAULT_VISION_MODEL,
      prompt: promptParts,
      output: { schema: AdminShoeCheckSchema },
    });

    if (!output) {
      return { success: false, error: 'AI model returned an empty response.' };
    }

    if (params.productId) {
      await firestoreDb
        .collection('products')
        .doc(params.productId)
        .update({
          adminShoeCheck: {
            ...output,
            checkedAt: new Date().toISOString(),
          },
        })
        .catch(() => undefined);
    }

    return { success: true, data: output };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to run AI shoe check.' };
  }
}
