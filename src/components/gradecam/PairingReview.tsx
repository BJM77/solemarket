'use client';

import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { QUALITY_DISCLAIMER } from '@/lib/gradecam/quality-score';
import {
  rotateCapturedSide,
  setManualPairing,
  type MultiCardSession,
  type RetakeTarget,
} from '@/lib/gradecam/multi/session';

export interface GradeCamBatchDefaults {
  price: string;
  tier: 'none' | 'bronze' | 'silver';
  condition: string;
}

interface Props {
  session: MultiCardSession;
  saving: boolean;
  batchDefaults: GradeCamBatchDefaults;
  onBatchDefaultsChange: (next: GradeCamBatchDefaults) => void;
  onSessionChange: (next: MultiCardSession) => void;
  onStartRetakeSingle: (frontIdx: number, target: RetakeTarget) => void;
  onRetakeAllBacks: () => void;
  onResetAll: () => void;
  onCreateDrafts: () => void;
}

const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Damaged'] as const;

export function PairingReview({
  session,
  saving,
  batchDefaults,
  onBatchDefaultsChange,
  onSessionChange,
  onStartRetakeSingle,
  onRetakeAllBacks,
  onResetAll,
  onCreateDrafts,
}: Props) {
  const pairing = session.pairing ?? {
    backToFront: [],
    frontToBack: new Array(session.fronts.length).fill(-1),
    confidence: [],
    unmatchedBacks: [],
    unmatchedFronts: session.fronts.map((_, i) => i),
    usedRelativeNormalization: false,
    centroidShiftFraction: 0,
    cameraShifted: false,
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

  const handleRotate = async (side: 'front' | 'back', index: number) => {
    const next = await rotateCapturedSide(session, side, index);
    onSessionChange(next);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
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

      {/* Camera-shift warning even when relative-layout normalization succeeded */}
      {pairing.cameraShifted && allPaired && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 flex items-center gap-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>
            Camera shifted between Fronts and Backs ({Math.round(pairing.centroidShiftFraction * 100)}% pan) — relative layout matched all cards, please glance over each pair below.
          </span>
        </div>
      )}

      {!allPaired && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              Some cards moved during flipping or weren&apos;t detected. Use the Pair dropdown to swap any back, retake a single card, or retake all backs.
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
                        style={front.rotationDeg ? { transform: `rotate(${front.rotationDeg}deg)` } : undefined}
                        className="w-full h-full object-cover transition-transform duration-200"
                      />
                    )}
                    <span className="absolute top-1.5 left-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/75 text-emerald-300">
                      Front #{frontIdx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRotate('front', frontIdx)}
                      disabled={saving}
                      title="Rotate front 90°"
                      aria-label={`Rotate card ${frontIdx + 1} front 90 degrees`}
                      className="absolute top-1.5 right-1.5 p-1 rounded bg-black/75 text-white hover:bg-black"
                    >
                      <RotateCw className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="relative aspect-[5/7] rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800">
                    {back ? (
                      <>
                        <img
                          src={back.previewUrl}
                          alt={`Card ${frontIdx + 1} Back`}
                          style={back.rotationDeg ? { transform: `rotate(${back.rotationDeg}deg)` } : undefined}
                          className="w-full h-full object-cover transition-transform duration-200"
                        />
                        <span className="absolute top-1.5 left-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/75 text-sky-300">
                          Back #{backIdx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleRotate('back', backIdx)}
                          disabled={saving}
                          title="Rotate back 90°"
                          aria-label={`Rotate card ${frontIdx + 1} back 90 degrees`}
                          className="absolute top-1.5 right-1.5 p-1 rounded bg-black/75 text-white hover:bg-black"
                        >
                          <RotateCw className="h-3 w-3" />
                        </button>
                        {confidence < 0.72 && (
                          <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-center">
                            Swap if wrong ({Math.round(confidence * 100)}%)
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
                          onClick={() => onStartRetakeSingle(frontIdx, 'back')}
                          className="h-7 text-[11px] border-zinc-700 bg-zinc-900 text-zinc-200"
                        >
                          <Camera className="h-3 w-3 mr-1" />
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

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => onStartRetakeSingle(frontIdx, 'front')}
                    className="h-7 px-2 text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800"
                  >
                    Retake front
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => onStartRetakeSingle(frontIdx, 'back')}
                    className="h-7 px-2 text-[11px] text-zinc-200 hover:text-white hover:bg-zinc-800"
                  >
                    <Camera className="h-3 w-3 mr-1" />
                    Retake back
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Batch Price / Bundle Tier / Condition Defaults */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/90 p-3.5 space-y-3">
        <div className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
          Batch Listing Defaults (Applied to all {session.fronts.length} drafts)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="gc-batch-price" className="text-zinc-400 font-medium">
              Price per card (AUD $)
            </label>
            <Input
              id="gc-batch-price"
              type="number"
              min={0}
              step="0.5"
              placeholder="e.g. 5 (optional)"
              value={batchDefaults.price}
              onChange={(e) =>
                onBatchDefaultsChange({ ...batchDefaults, price: e.target.value })
              }
              disabled={saving}
              className="h-8 bg-zinc-950 border-zinc-700 text-white"
            />
          </div>

          <div className="space-y-1">
            <span className="text-zinc-400 font-medium block">Bundle Tier</span>
            <div className="flex items-center gap-1">
              {(['none', 'bronze', 'silver'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={saving}
                  onClick={() => onBatchDefaultsChange({ ...batchDefaults, tier: t })}
                  className={`flex-1 h-8 rounded-md text-xs font-bold capitalize border transition-colors ${
                    batchDefaults.tier === t
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-zinc-950 text-zinc-300 border-zinc-700 hover:bg-zinc-800'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="gc-batch-cond" className="text-zinc-400 font-medium">
              Condition
            </label>
            <select
              id="gc-batch-cond"
              value={batchDefaults.condition}
              onChange={(e) =>
                onBatchDefaultsChange({ ...batchDefaults, condition: e.target.value })
              }
              disabled={saving}
              className="w-full h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-white"
            >
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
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
