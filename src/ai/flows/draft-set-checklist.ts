/**
 * AI draft of a card set checklist (server only, not a server action itself).
 * The draft is NEVER saved by itself: it is put in the paste box for the customer to check,
 * edit and save, and is labelled as an unverified AI draft. Same Gemini setup and model
 * fallback chain as the rest of the app; always returns a plain result instead of throwing.
 */
import { z } from 'genkit';
import { ai } from '@/ai/genkit';
import { getGeminiApiKey } from '@/lib/ai/gemini-key';
import { runPromptWithFallback, VISION_MODEL_CHAIN } from '@/ai/utils/model-fallback';
import { sanitizeEntries, setDisplayName, type ChecklistEntry, type TrackedSetInput } from '@/lib/collection/sets';

export const AI_CHECKLIST_MAX = 400;

const DraftSchema = z.object({
  cards: z.array(z.object({
    number: z.string().describe('Card number exactly as printed, e.g. "1", "136", "TG01".'),
    name: z.string().describe('Player or character name.'),
    team: z.string().optional().describe('Team (sports) or rarity (TCG).'),
    rookie: z.boolean().optional().describe('True for a rookie card (RC).'),
  })),
  confident: z.boolean().optional().describe('False if you are unsure this is the real checklist.'),
});
type Draft = z.infer<typeof DraftSchema>;

export function checklistPrompt(set: TrackedSetInput): string {
  return `You are a trading card checklist expert. List the BASE SET checklist for: ${setDisplayName(set)}.
Rules:
- Base cards only, in card-number order. No parallels, inserts, autographs or memorabilia cards.
- Give at most ${AI_CHECKLIST_MAX} cards.
- Only include cards you are confident exist with that number. If you do not know this set well, return fewer cards and set confident=false.
- Never invent players or numbers to fill gaps.`;
}

type Generate = (prompt: string, model: string) => Promise<{ output: Draft | null | undefined }>;
const genkitGenerate: Generate = (prompt, model) =>
  ai.generate({ model, prompt, output: { schema: DraftSchema }, config: { maxOutputTokens: 16000 } }) as any;

export type ChecklistDraftResult =
  | { ok: true; entries: ChecklistEntry[]; confident: boolean }
  | { ok: false; error: string };

export async function draftSetChecklist(
  set: TrackedSetInput,
  opts: { generate?: Generate; env?: Record<string, string | undefined>; models?: readonly string[] } = {},
): Promise<ChecklistDraftResult> {
  if (!getGeminiApiKey(opts.env)) return { ok: false, error: 'AI is not set up on the server. Paste a checklist instead.' };
  const generate = opts.generate ?? genkitGenerate;
  try {
    const { output } = await runPromptWithFallback<null, Draft>(
      (_i, o) => generate(checklistPrompt(set), o?.model),
      null,
      { label: 'setChecklistDraft', models: opts.models ?? VISION_MODEL_CHAIN, timeoutMs: 60_000, budgetMs: 90_000, passes: 1 },
    );
    const entries = sanitizeEntries((output?.cards || []).map((c) => ({ number: c.number, name: c.name, note: c.team, rookie: c.rookie })), AI_CHECKLIST_MAX);
    if (!entries.length) return { ok: false, error: 'The AI did not know this set. Paste a checklist instead.' };
    return { ok: true, entries, confident: output?.confident !== false };
  } catch (e) {
    console.error('[set-tracker] AI checklist draft failed:', String((e as any)?.message ?? e).slice(0, 300));
    const m = String((e as any)?.message ?? e ?? '').toLowerCase();
    if (/quota|429|resource_exhausted|rate/.test(m)) return { ok: false, error: 'The AI is busy right now. Wait a minute and try again, or paste a checklist.' };
    if (/timed out|timeout|deadline/.test(m)) return { ok: false, error: 'The AI took too long. Try again, or paste a checklist.' };
    return { ok: false, error: 'The AI could not draft this checklist. Try again, or paste a checklist.' };
  }
}
