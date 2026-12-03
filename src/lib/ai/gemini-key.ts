/**
 * The Gemini API key, from whichever env var this deployment has. apphosting.yaml provides
 * GOOGLE_GENAI_API_KEY and GEMINI_API_KEY; GOOGLE_API_KEY is only a local/legacy fallback
 * (its secret was removed from apphosting.yaml on 15 Oct 2026, which silently broke every
 * caller that read only GOOGLE_API_KEY). Server only. Never log the value.
 */
export function getGeminiApiKey(env: Record<string, string | undefined> = process.env): string | null {
  for (const k of ['GOOGLE_GENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY']) {
    const v = env[k]?.trim().replace(/^["']|["']$/g, '');
    if (v) return v;
  }
  return null;
}
