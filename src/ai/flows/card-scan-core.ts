/**
 * Shared SamCam card identification (server only, not a server action itself).
 * Used by /samcam/api/identify (auto-fill after capture) and deepScanCardSafe (the AI Check
 * button). Runs through the same model fallback chain as Autofast, with timeouts, and always
 * returns a plain result instead of throwing so the phone can show a real error + Retry.
 */
import { z } from 'genkit';
import { ai } from '@/ai/genkit';
import { getGeminiApiKey } from '@/lib/ai/gemini-key';
import { runPromptWithFallback, VISION_MODEL_CHAIN } from '@/ai/utils/model-fallback';

export const CardScanSchema = z.object({
  cardName: z.string().describe('The name of the player or Pokemon on the card.'),
  setName: z.string().optional().describe('Set / product line, e.g. Panini Prizm, Prismatic Evolutions.'),
  cardNumber: z.string().optional().describe('Card number exactly as printed, e.g. 150/150, #24, SV049.'),
  sport: z.string().optional().describe('Pokemon, Basketball, Football, Baseball, Soccer, Yu-Gi-Oh, ...'),
  year: z.number().nullable().optional().describe('Release year (from copyright text on the back if needed).'),
  pokemonCode: z.string().optional().describe('Pokemon set code like SV4a, if Pokemon.'),
  rarity: z.string().optional().describe('Rarity, e.g. Rare, Holo Rare, Secret Rare.'),
  isRare: z.boolean().optional().describe('Holo/foil/numbered/special treatment.'),
  description: z.string().optional().describe('A 1-3 sentence factual listing description, no price.'),
  manufacturer: z.string().optional().describe('Panini, Topps, Upper Deck, The Pokemon Company, Konami, ...'),
  subCategory: z.string().optional().describe('Sports Cards, Pokemon TCG, NBA Cards, ...'),
  condition: z.string().optional().describe('Mint, Near Mint, Lightly Played, Moderately Played, Damaged.'),
  confidence: z.number().min(0).max(1).optional().describe('Overall confidence 0-1.'),
});
export type CardScan = z.infer<typeof CardScanSchema>;

export const CARD_SCAN_PROMPT = `You are an expert trading card cataloger (sports cards, Pokemon, all TCGs).
Examine the front and (if given) back photos carefully.
- Card number: bottom corners of the front, or the back footer / small boxes. Copy it exactly.
- Set name: logos and watermarks on the front, full set name on the back (Prizm, Select, Donruss, Chrome, Bowman, Pokemon expansion names).
- Year: copyright text on the back (e.g. "© 2024 Panini").
- Manufacturer from logos or copyright text.
- Condition: your best estimate from corners, edges and surface.
Give a short factual listing description. If unsure of a field, give your best guess from the design; never invent a serial number.`;

export type CardScanResult =
  | { ok: true; data: CardScan; model: string }
  | { ok: false; error: string; code: 'NO_KEY' | 'BAD_INPUT' | 'AI_FAILED' };

/** Max data-URI length accepted per image (~3 MB of JPEG). Callers should send ~1280 px images. */
export const MAX_IMAGE_CHARS = 4_000_000;
const isDataUri = (s: unknown): s is string => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(s);

type Generate = (parts: any[], model: string) => Promise<{ output: CardScan | null | undefined }>;
const genkitGenerate: Generate = (parts, model) =>
  ai.generate({ model, prompt: parts, output: { schema: CardScanSchema } }) as any;

/** Plain-English reason for the phone (no keys, no stack traces). */
export function friendlyAiError(e: unknown): string {
  const m = String((e as any)?.message ?? e ?? '').toLowerCase();
  if (/api key|api_key|permission|unauthenticated|403/.test(m)) return 'The AI service rejected the server key. Ask the site admin to check the Gemini API key.';
  if (/quota|429|resource_exhausted|rate/.test(m)) return 'The AI service is busy (rate limit). Wait a minute and tap Retry.';
  if (/timed out|timeout|deadline/.test(m)) return 'The AI took too long to answer. Tap Retry.';
  if (/too large|payload|413/.test(m)) return 'The photo was too large for the AI. Retake it and try again.';
  return 'The AI could not read this card. Tap Retry, or fill in the details yourself.';
}

/**
 * Identify a card from front (+ optional back) image data URIs.
 * `generate` and `env` are injectable for tests.
 */
export async function scanCardImages(
  front: string,
  back?: string | null,
  opts: { generate?: Generate; env?: Record<string, string | undefined>; models?: readonly string[]; budgetMs?: number; timeoutMs?: number } = {},
): Promise<CardScanResult> {
  if (!getGeminiApiKey(opts.env)) {
    return { ok: false, code: 'NO_KEY', error: 'AI auto-fill is not set up on the server (no Gemini API key). Fill in the details yourself for now.' };
  }
  if (!isDataUri(front) || front.length > MAX_IMAGE_CHARS || (back != null && back !== '' && (!isDataUri(back) || back.length > MAX_IMAGE_CHARS))) {
    return { ok: false, code: 'BAD_INPUT', error: 'The photo could not be sent to the AI (wrong format or too large). Retake it and try again.' };
  }
  const parts: any[] = [{ text: CARD_SCAN_PROMPT }, { text: '\n--- FRONT OF CARD ---' }, { media: { url: front } }];
  if (back) parts.push({ text: '\n--- BACK OF CARD ---' }, { media: { url: back } });
  else parts.push({ text: '\nOnly the front is available: read as much as you can from it.' });
  const generate = opts.generate ?? genkitGenerate;
  try {
    const { output, model } = await runPromptWithFallback<null, CardScan>(
      (_i, o) => generate(parts, o?.model),
      null,
      { label: 'samcamScan', models: opts.models ?? VISION_MODEL_CHAIN, timeoutMs: opts.timeoutMs ?? 25_000, budgetMs: opts.budgetMs ?? 50_000, passes: 1 },
    );
    if (!output?.cardName) return { ok: false, code: 'AI_FAILED', error: 'The AI could not read the card name. Tap Retry, or fill in the details yourself.' };
    return { ok: true, data: output, model };
  } catch (e) {
    console.error('[samcam] card scan failed:', String((e as any)?.message ?? e).slice(0, 300));
    return { ok: false, code: 'AI_FAILED', error: friendlyAiError(e) };
  }
}
