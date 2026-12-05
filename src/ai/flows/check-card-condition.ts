'use server';
import { assertRateLimit } from '@/lib/rate-limit-guard';


import { AI_CONFIG } from '@/config/ai';
import { ai } from '@/ai/genkit';
import { cardConditionInputSchema, cardConditionOutputSchema, type CardConditionInput, type CardConditionOutput } from './schemas';
import { runAIWorkflow } from '../workflow-engine';

/**
 * Assesses the condition of a collector card based on its images.
 * @param input An object containing data URIs for the front and back images of the card.
 * @returns {Promise<CardConditionOutput>} A promise that resolves to a detailed condition report.
 */
export async function checkCardCondition(input: CardConditionInput): Promise<any> {
    await assertRateLimit('ai', { limit: 60, windowSeconds: 600, persistent: true });
    return await runAIWorkflow<CardConditionOutput>(
        input,
        async (validatedInput) => {
            const { output } = await checkCardConditionPrompt(validatedInput);
            if (!output) throw new Error('Failed to get a response from the AI model.');
            return output;
        },
        {
            feature: 'card-condition-grader',
            usageType: 'vision_analysis',
            maxRetries: 2
        }
    );
}

const checkCardConditionPrompt = ai.definePrompt({
    name: 'checkCardConditionPrompt',
    model: AI_CONFIG.DEFAULT_VISION_MODEL,
    input: { schema: cardConditionInputSchema },
    output: { schema: cardConditionOutputSchema },
    prompt: `You are a trading card inspection assistant helping a collector or seller spot visible condition issues.
    Do NOT predict a grading company score and do NOT mention any third-party grading companies.
    Analyze the front and back images of this trading card objectively based ONLY on what is clearly visible.

    Images:
    - Front: {{media url=frontImageUri}}
    - Back: {{media url=backImageUri}}

    Your task is to provide a clear, honest visual inspection summary based ONLY on the provided images:
    1.  **Overall Summary (grade field):** Provide a short, brand-neutral condition summary (e.g., "Clean — No Major Visible Issues", "Minor Wear Noted", "Visible Defects — Inspect Closely", or "Insufficient Photo Quality"). Never output a 1–10 numeric grade or name any grading company.
    2.  **Corners:** Note any visible whitening, fraying, or rounding on all four corners (front and back). If glare or lighting hides a corner, say so explicitly.
    3.  **Edges:** Note any visible chipping, whitening, or roughness along the edges.
    4.  **Surface:** Note only clearly visible scratches, print lines, dimples, or stains. Always remind the user that flat photos cannot reliably verify micro-scratches or holo surface flaws (angled light is required).
    5.  **Centering:** Note whether borders appear visibly even or off-center, and remind the user to use the interactive Centering tool for exact pixel measurements. If the card is borderless/full-art, state that centering cannot be measured from borders.
    6.  **Image Quality:** Determine if the provided images are clear and high-resolution enough for visual inspection. If blurry, poorly lit, sleeved, or glary, set 'isImageQualitySufficient' to false and explain how to retake the photo. Do not guess when image quality is poor.

    Do not invent details not visible in the images.
    `,
});
