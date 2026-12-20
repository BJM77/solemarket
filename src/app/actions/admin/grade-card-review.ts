'use server';

import { z } from 'zod';
import { ai } from '@/ai/genkit';
import { AI_CONFIG } from '@/config/ai';
import { firestoreDb } from '@/lib/firebase/admin';
import { requireAdminAction } from '@/lib/security/admin-guard';

const SideReviewSchema = z.object({
  score: z.number().min(0).max(10).describe('Condition score for this side from 0 to 10'),
  centeringRatio: z.string().describe('Estimated L/R and T/B centering ratio for this side, or "Borderless"'),
  corners: z.string().describe('Corner sharpness, whitening, dings, or rounding on this side'),
  edges: z.string().describe('Edge chipping, whitening, silvering, or roughness on this side'),
  surface: z.string().describe('Surface gloss, print quality, and visible flaws on this side'),
  majorIssues: z.array(z.string()).describe('Any major scratches, creases, print lines, dimples, or defects on this side; empty array if none'),
});

const AdminGradeResultSchema = z.object({
  overallGrade: z.number().min(0).max(10).describe('Potential numeric condition grade from 0 to 10 (half-points allowed, e.g. 8.5, 9, 9.5, 10)'),
  gradeLabel: z.string().describe('Short label such as Gem Mint, Mint, Near Mint-Mint, Near Mint, Excellent, or Damaged'),
  centering: z.object({
    score: z.number().min(0).max(10),
    ratioEstimate: z.string().describe('Estimated L/R and T/B ratio, e.g. "55/45 L-R, 50/50 T-B" or "Borderless"'),
    notes: z.string(),
  }),
  corners: z.object({
    score: z.number().min(0).max(10),
    notes: z.string().describe('Overall assessment of all 4 corners across front and back'),
  }),
  edges: z.object({
    score: z.number().min(0).max(10),
    notes: z.string().describe('Overall assessment of edges across front and back'),
  }),
  surface: z.object({
    score: z.number().min(0).max(10),
    majorIssues: z.array(z.string()).describe('List of any major scratches, print lines, creases, dimples, stains, or foil defects visible; empty array if none'),
    notes: z.string().describe('Overall assessment of card face, gloss, holo/refractor surface, and print quality'),
  }),
  frontReview: SideReviewSchema.describe('Dedicated visual review of the FRONT of the card'),
  backReview: SideReviewSchema.nullable().describe('Dedicated visual review of the BACK of the card, or null if no back image was provided'),
  recommendation: z.string().describe('Actionable advice for the super admin (e.g. worth submitting for grading vs. sell raw)'),
});

export type SideReview = z.infer<typeof SideReviewSchema>;
export type AdminGradeResult = z.infer<typeof AdminGradeResultSchema> & {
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

export async function runAdminCardGradeReviewAction(
  idToken: string,
  params: { productId?: string; frontImageUrl: string; backImageUrl?: string | null; title?: string }
): Promise<{ success: true; data: AdminGradeResult } | { success: false; error: string }> {
  try {
    await requireAdminAction(idToken);

    if (!params.frontImageUrl) {
      return { success: false, error: 'No front image available for this listing.' };
    }

    const frontDataUri = await fetchImageAsDataUri(params.frontImageUrl);
    const backDataUri = params.backImageUrl
      ? await fetchImageAsDataUri(params.backImageUrl).catch(() => null)
      : null;

    const promptParts: any[] = [
      {
        text: `You are an expert trading card pre-grader performing a strict visual quality inspection for a marketplace super admin.
Do not mention any third-party grading company names in your response.
Card title: ${params.title || 'Trading Card'}

Inspect the full-resolution raw image(s) carefully and return a realistic potential grade from 0 to 10 (be strict and honest — do not inflate grades):
1. Provide a dedicated **frontReview** (score 0-10, centeringRatio, corners, edges, surface, and any majorIssues like scratches/creases/print lines).
2. ${backDataUri ? 'Provide a dedicated **backReview** (score 0-10, centeringRatio, corners, edges, surface, and any majorIssues like whitening/chipping/scratches on the back).' : 'No back image was provided, so set **backReview** to null and note in recommendation that this is a front-only estimate.'}
3. Provide combined sub-scores (centering, corners, edges, surface), the **overallGrade (0-10)**, and a clear **recommendation**.`,
      },
      { text: 'FRONT image of the card:' },
      { media: { url: frontDataUri } },
    ];

    if (backDataUri) {
      promptParts.push({ text: 'BACK image of the card:' });
      promptParts.push({ media: { url: backDataUri } });
    }

    const response = await ai.generate({
      model: AI_CONFIG.DEFAULT_VISION_MODEL,
      prompt: promptParts,
      output: { schema: AdminGradeResultSchema },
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

    const resultWithUsage: AdminGradeResult = {
      ...output,
      ...(tokenUsage ? { tokenUsage } : {}),
    };

    if (params.productId) {
      await firestoreDb
        .collection('products')
        .doc(params.productId)
        .update({
          adminGradeCheck: {
            ...resultWithUsage,
            checkedAt: new Date().toISOString(),
          },
        })
        .catch(() => undefined);
    }

    return { success: true, data: resultWithUsage };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to run AI card grade review.' };
  }
}
