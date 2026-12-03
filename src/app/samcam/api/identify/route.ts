import { NextRequest, NextResponse } from "next/server";
import stringSimilarity from "string-similarity";
import { defaultPlayers } from "@/samcam/lib/players";
import { scanCardImages } from "@/ai/flows/card-scan-core";

// Gemini can take a while on two photos; the fallback chain has its own 50 s budget.
export const maxDuration = 60;

const INTERNAL_TOKEN = process.env.INTERNAL_API_SECRET || "benched_studio_v4_6_secure";

/**
 * SamCam auto-fill. Returns 200 with the card fields, or a non-200 JSON
 * `{ error, code, identificationSource: 'ERROR' }` the phone shows with a Retry button.
 * (It used to read only GOOGLE_API_KEY, which App Hosting no longer provides, and then
 * answered 200 with empty fields, so the phone showed "ID SOURCE: ERROR" and nothing else.)
 */
export async function POST(req: NextRequest) {
  if (req.headers.get("X-Benched-Token") !== INTERNAL_TOKEN) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request", code: "BAD_INPUT", identificationSource: "ERROR" }, { status: 400 }); }
  const { frontImage, backImage } = body ?? {};
  if (!frontImage) return NextResponse.json({ error: "Missing front image", code: "BAD_INPUT", identificationSource: "ERROR" }, { status: 400 });

  const res = await scanCardImages(frontImage, backImage || null);
  if (!res.ok) {
    const status = res.code === 'NO_KEY' ? 503 : res.code === 'BAD_INPUT' ? 400 : 502;
    return NextResponse.json({ error: res.error, code: res.code, identificationSource: 'ERROR' }, { status });
  }
  const aiData = res.data;
  // Database match: snap a near-exact player name onto the known list.
  const matches = stringSimilarity.findBestMatch(aiData.cardName || "", defaultPlayers.map((p) => p.name));
  if (matches.bestMatch.rating > 0.85) {
    const p = defaultPlayers.find((pl) => pl.name === matches.bestMatch.target);
    return NextResponse.json({ ...aiData, cardName: p?.name, sport: p?.sport, identificationSource: 'DATABASE_MATCH', identificationConfidence: matches.bestMatch.rating });
  }
  return NextResponse.json({ ...aiData, identificationSource: 'AI_FALLBACK', identificationConfidence: aiData.confidence ?? 0.5 });
}
