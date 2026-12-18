'use client';

import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { QUALITY_DISCLAIMER } from '@/lib/gradecam/quality-score';
import { detectCardsInRgba } from '@/lib/gradecam/multi/detect-multi';
import { assessAndRectifyCard } from '@/lib/gradecam/multi/perspective-metrics';
import {
  replaceBackForFront,
  setManualPairing,
  type MultiCardSession,
} from '@/lib/gradecam/multi/session';

interface Props {
  session: MultiCardSession;
  saving: boolean;
  onSessionChange: (next: MultiCardSession) => void;
  onRetakeAllBacks: () => void;
  onResetAll: () => void;
  onCreateDrafts: () => void;
}

export function PairingReview({
  session,
  saving,
  onSessionChange,
  onRetakeAllBacks,
  onResetAll,
  onCreateDrafts,
}: Props) {
  const singleBackInputRef = useRef<HTMLInputElement | null>(null);
  const [retakeTargetFront, setRetakeTargetFront] = useState<number | null>(null);
  const [replacingFront, setReplacingFront] = useState<number | null>(null);

  const pairing = session.pairing ?? {
    backToFront: [],
    frontToBack: new Array(session.fronts.length).fill(-1),
    confidence: [],
    unmatchedBacks: [],
    unmatchedFronts: session.fronts.map((_, i) => i),
  };

  const pairs = pairing.frontToBack.map((backIdx, frontIdx) => ({
    frontIdx,
    backIdx,
    confidence: backIdx >= 0 ? pairing.confidence[backIdx] ?? 0 : 0,
  }));

  const pairedCount = pairs.filter((p) => p.backIdx >= 0).length;
  const allPaired = pairedCount === session.fronts.length && pairing.unmatchedBacks.length === 0;

  const handleManualSelect = async (frontIdx: number, rawVal: string) => {
    const backIdx = Number(rawVal);
    const next = await setManualPairing(session, frontIdx, backIdx);
    onSessionChange(next);
  };

  const triggerSingleBackReplace = (frontIdx: number) => {
    setRetakeTargetFront(frontIdx);
    singleBackInputRef.current?.click();
  };

  const handleSingleBackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const frontIdx = retakeTargetFront;
    if (!file || frontIdx === null) return;

    setReplacingFront(frontIdx);
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load replacement back image.'));
        img.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, c.width, c.height);

      // Detect and rectify the card in the replacement shot (or use full 5:7 center crop fallback)
      const detected = detectCardsInRgba(imageData.data, c.width, c.height, { minArea: 0.04, maxArea: 0.96 });
      const targetQuad =
        detected[0]?.quad ?? [
          { x: c.width * 0.08, y: c.height * 0.08 },
          { x: c.width * 0.92, y: c.height * 0.08 },
          { x: c.width * 0.92, y: c.height * 0.92 },
          { x: c.width * 0.08, y: c.height * 0.92 },
        ];
      const assessed = await assessAndRectifyCard(imageData, targetQuad, frontIdx);
      const next = await replaceBackForFront(session, frontIdx, {
        quad: session.fronts[frontIdx].quad,
        angleDeg: detected[0]?.angleDeg ?? 0,
        quality: assessed.quality,
        blob: assessed.blob,
        previewUrl: URL.createObjectURL(assessed.blob),
      });
      onSessionChange(next);
    } finally {
      URL.revokeObjectURL(url);
      setReplacingFront(null);
      setRetakeTargetFront(null);
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={singleBackInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleSingleBackFile}
        className="hidden"
      />

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-white">
              Step 3 of 3 — Review Spatial Pairs ({pairedCount}/{session.fronts.length} paired)
            </h2>
            {allPaired ? (
              <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30">
                All Matched
              </Badge>
            ) : (
              <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/30">
                Check Unmatched
              </Badge>
            )}
          </div>
          <p className="text-xs text-zinc-400 mt-0.5">{QUALITY_DISCLAIMER}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onResetAll}
          disabled={saving}
          className="text-zinc-400 hover:text-white hover:bg-zinc-800"
        >
          <Trash2 className="h-3.5 w-3.5 mr-1.5" />
          Discard batch
        </Button>
      </div>

      {!allPaired && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              Some cards moved during flipping or weren&apos;t detected. Pick a back from the dropdown on any card, retake a single back, or retake all backs.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onRetakeAllBacks}
            disabled={saving}
            className="font-semibold"
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1" />
            Retake All Backs
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {pairs.map(({ frontIdx, backIdx, confidence }) => {
          const front = session.fronts[frontIdx];
          const back = backIdx >= 0 ? session.backs[backIdx] : null;
          const frontBqi = front?.quality.bqi.composite ?? 0;
          const backBqi = back?.quality.bqi.composite ?? null;
          const combinedBqi = backBqi !== null ? Math.round((frontBqi + backBqi) / 2) : frontBqi;
          const band = front?.quality.bqi.band ?? 'retake';
          const reasons = [
            ...(front?.quality.bqi.reasons ?? []),
            ...(back?.quality.bqi.reasons ?? []),
          ].slice(0, 2);

          return (
            <div
              key={frontIdx}
              className="rounded-2xl border border-zinc-800 bg-zinc-900 overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between text-xs">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    Card #{frontIdx + 1}
                    {back ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    )}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      band === 'excellent' || band === 'good'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : band === 'fair'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    BQI {combinedBqi}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 p-2.5 bg-zinc-950/60">
                  <div className="relative aspect-[5/7] rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800">
                    {front && (
                      <img
                        src={front.previewUrl}
                        alt={`Card ${frontIdx + 1} Front`}
                        className="w-full h-full object-cover"
                      />
                    )}
                    <span className="absolute top-1.5 left-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/75 text-emerald-300">
                      Front #{frontIdx + 1}
                    </span>
                  </div>

                  <div className="relative aspect-[5/7] rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800">
                    {back ? (
                      <>
                        <img
                          src={back.previewUrl}
                          alt={`Card ${frontIdx + 1} Back`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/75 text-sky-300">
                          Back #{backIdx + 1}
                        </span>
                        {confidence < 0.72 && (
                          <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-center">
                            Verify match ({Math.round(confidence * 100)}%)
                          </span>
                        )}
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center text-zinc-500 text-xs gap-2">
                        <span>No back matched</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => triggerSingleBackReplace(frontIdx)}
                          className="h-7 text-[11px] border-zinc-700 bg-zinc-900 text-zinc-200"
                        >
                          Snap Back
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {reasons.length > 0 && (
                  <div className="px-3 py-1.5 text-[11px] text-amber-300/90 bg-amber-500/5 border-t border-zinc-800">
                    {reasons[0]}
                  </div>
                )}
              </div>

              <div className="p-2.5 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-1.5 text-zinc-400">
                  <span>Pair:</span>
                  <select
                    value={backIdx}
                    onChange={(e) => void handleManualSelect(frontIdx, e.target.value)}
                    disabled={saving}
                    className="h-7 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-200"
                    aria-label={`Select paired back for Front ${frontIdx + 1}`}
                  >
                    <option value={-1}>Unmatched (front only)</option>
                    {session.backs.map((b, bi) => (
                      <option key={b.index} value={bi}>
                        Back #{bi + 1} (BQI {b.quality.bqi.composite})
                      </option>
                    ))}
                  </select>
                </label>

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving || replacingFront === frontIdx}
                  onClick={() => triggerSingleBackReplace(frontIdx)}
                  className="h-7 px-2 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800"
                >
                  {replacingFront === frontIdx ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                  ) : (
                    <ImagePlus className="h-3.5 w-3.5 mr-1" />
                  )}
                  Retake back
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onRetakeAllBacks}
          disabled={saving}
          className="border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
        >
          <RotateCcw className="h-4 w-4 mr-1.5" />
          Retake All Backs
        </Button>
        <Button
          type="button"
          onClick={onCreateDrafts}
          disabled={saving || session.fronts.length === 0}
          className="flex-1 font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              Uploading &amp; AI-Identifying {session.fronts.length} Cards…
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4 mr-2" />
              Create {session.fronts.length} Draft Listing{session.fronts.length === 1 ? '' : 's'} &amp; Review
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
