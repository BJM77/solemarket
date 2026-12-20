'use server';

import { z } from 'zod';
import { ai } from '@/ai/genkit';
import { AI_CONFIG } from '@/config/ai';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';

const AuthenticityCheckItemSchema = z.object({
  area: z.string().describe('Key authenticity inspection area (e.g. Inside Size Tag, Footbed / Insole Stitching, Heel Logo & Shape, Side Logo / Swoosh, Toebox & Perforations, Outsole & Tread, Box Label)'),
  status: z.enum(['checked_ok', 'flagged', 'not_checked']).describe('checked_ok if clearly visible and looks consistent, flagged if suspicious, not_checked if photo is missing or too blurry to verify'),
  note: z.string().describe('If not_checked, MUST say: "Not checked — Request picture of <area> and review once the new picture has been added." Otherwise give a concise finding.'),
});

const AdminShoeCheckSchema = z.object({
  conditionScore: z.number().min(0).max(10).describe('Overall sneaker condition score from 0 to 10 (half-points allowed)'),
  conditionLabel: z.string().describe('Short condition band: Deadstock (DS), VNDS, Gently Worn, Moderate Wear, or Heavy Wear'),
  authenticityRisk: z.enum(['low', 'medium', 'high']).describe('Visual replica/counterfeit risk level based on the provided photos'),
  authenticityConfidence: z.number().min(0).max(100).describe('Percentage confidence (0-100) that the shoes are genuine based on visible evidence'),
  authenticitySummary: z.string().describe('Brief overall authenticity pre-check summary'),
  conditionBreakdown: z.object({
    uppers: z.string().describe('Condition of leather, suede, mesh, knit, scuffs, or stains, or "Not checked" if not visible'),
    creasing: z.string().describe('Toebox and vamp creasing assessment, or "Not checked" if not visible'),
    midsoleOutsole: z.string().describe('Midsole yellowing/paint chips, outsole tread wear, star loss, or heel drag, or "Not checked" if not visible'),
    interiorHeel: z.string().describe('Sockliner pilling, insole logo wear, heel collar condition, or "Not checked" if not visible'),
  }),
  authenticityChecklist: z.array(AuthenticityCheckItemSchema).describe('Checklist covering Inside Size Tag, Footbed / Insole Stitching, Heel Logo & Shape, Side Logo / Swoosh, Toebox & Perforations, Outsole & Tread, and Box Label — mark any unseen area as not_checked'),
  redFlags: z.array(z.string()).describe('Specific visual areas that may indicate a replica/copy (stitching flaws, logo/Swoosh/Jumpman shape or placement, toebox/heel silhouette, glue stains, size-tag font/spacing, box label mismatch); empty array if none spotted'),
  missingPhotos: z.array(z.string()).describe('Actionable photo requests formatted as "Request picture of <specific area> and review once the new picture has been added."'),
  recommendation: z.string().describe('Actionable advice for the super admin (approve, request specific close-up photos, or hold for manual review)'),
});

export type AdminShoeCheckResult = z.infer<typeof AdminShoeCheckSchema> & {
  tokenUsage?: { inputTokens: number; outputTokens: number; totalTokens: number };
};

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
2. **Authenticity Checklist & Red-Flag Check**: Evaluate all 7 key areas in **authenticityChecklist** (Inside Size Tag, Footbed / Insole Stitching, Heel Logo & Shape, Side Logo / Swoosh, Toebox & Perforations, Outsole & Tread, Box Label).
   - If an area IS clearly visible and looks consistent, mark status as 'checked_ok'.
   - If an area looks suspicious or non-genuine, mark status as 'flagged' and add it to **redFlags**.
   - If an area is NOT visible or too blurry to verify, you MUST mark status as 'not_checked' and set note to: "Not checked — Request picture of <area> and review once the new picture has been added."
   - Also mark any unseen conditionBreakdown field as "Not checked — photo not available."
3. **Missing Verification Photos**:
   - If you have VERY HIGH confidence (>= 85%) that the shoes are legitimate (authenticityRisk is 'low' and redFlags is empty), do NOT request further images — return an empty array [] for **missingPhotos**.
   - ONLY if there is uncertainty (authenticityConfidence < 85, authenticityRisk is 'medium' or 'high', or redFlags is non-empty), add entries to **missingPhotos** phrased as: "Request picture of <specific area> and review once the new picture has been added."
4. **Recommendation**: Clear next step for the super admin.`,
      },
    ];

    dataUris.forEach((uri, idx) => {
      promptParts.push({ text: `Photo ${idx + 1}:` });
      promptParts.push({ media: { url: uri } });
    });

    const response = await ai.generate({
      model: AI_CONFIG.DEFAULT_VISION_MODEL,
      prompt: promptParts,
      output: { schema: AdminShoeCheckSchema },
    });
    const output = response.output;

    if (!output) {
      return { success: false, error: 'AI model returned an empty response.' };
    }

    const usage = response.usage;
    const tokenUsage = usage
      ? {
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          totalTokens: usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
        }
      : undefined;

    const highConfidenceLegit =
      output.authenticityRisk === 'low' &&
      output.redFlags.length === 0 &&
      output.authenticityConfidence >= 85;

    const resultWithUsage: AdminShoeCheckResult = {
      ...output,
      missingPhotos: highConfidenceLegit ? [] : output.missingPhotos,
      ...(tokenUsage ? { tokenUsage } : {}),
    };

    if (params.productId) {
      await firestoreDb
        .collection('products')
        .doc(params.productId)
        .update({
          adminShoeCheck: {
            ...resultWithUsage,
            checkedAt: new Date().toISOString(),
          },
        })
        .catch(() => undefined);
    }

    return { success: true, data: resultWithUsage };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to run AI shoe check.' };
  }
}
