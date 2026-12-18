'use client';

import { ArrowRight, FlipHorizontal2, RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CapturedCardSide } from '@/lib/gradecam/multi/session';
import { QUALITY_DISCLAIMER } from '@/lib/gradecam/quality-score';

interface Props {
  fronts: CapturedCardSide[];
  onRotateFront: (index: number) => void;
  onReady: () => void;
  onRetakeFronts: () => void;
}

export function FlipGuide({ fronts, onRotateFront, onReady, onRetakeFronts }: Props) {
  return (
    <div className="space-y-5 py-4">
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/25 p-5 text-center space-y-2">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
          <FlipHorizontal2 className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-white">
          Flip each card over in place ({fronts.length} front{fronts.length === 1 ? '' : 's'} rectified)
        </h2>
        <p className="text-zinc-300 text-xs max-w-md mx-auto leading-relaxed">
          Turn each card over right where it sits — don&apos;t shuffle their spots.{' '}
          <strong className="text-emerald-300">
            Tip: if you can, keep your phone in the same spot too.
          </strong>{' '}
          Spatial matching pairs each back to its front automatically.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {fronts.map((f, idx) => {
          const bqi = f.quality.bqi.composite;
          const band = f.quality.bqi.band;
          return (
            <div key={f.index} className="rounded-xl border border-zinc-800 bg-zinc-900/90 p-2 space-y-1.5">
              <div className="relative aspect-[5/7] rounded-lg overflow-hidden bg-zinc-950">
                <img
                  src={f.previewUrl}
                  alt={`Rectified Front ${idx + 1}`}
                  style={f.rotationDeg ? { transform: `rotate(${f.rotationDeg}deg)` } : undefined}
                  className="w-full h-full object-cover transition-transform duration-200"
                />
                <div className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full bg-emerald-400 text-slate-950 text-xs font-black flex items-center justify-center shadow">
                  {idx + 1}
                </div>
                <button
                  type="button"
                  onClick={() => onRotateFront(idx)}
                  title="Rotate 90°"
                  aria-label={`Rotate front ${idx + 1} 90 degrees`}
                  className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/75 text-white hover:bg-black"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <div
                  className={`absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded text-[10px] font-bold ${
                    band === 'excellent' || band === 'good'
                      ? 'bg-emerald-500/90 text-slate-950'
                      : band === 'fair'
                        ? 'bg-amber-400/90 text-slate-950'
                        : 'bg-rose-500/90 text-white'
                  }`}
                >
                  BQI {bqi}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-zinc-500 text-center">{QUALITY_DISCLAIMER}</p>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          onClick={onRetakeFronts}
          className="border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
        >
          <RotateCcw className="h-4 w-4 mr-1.5" />
          Retake Fronts
        </Button>
        <Button
          type="button"
          onClick={onReady}
          className="flex-1 font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          Ready — Capture Backs
          <ArrowRight className="h-4 w-4 ml-1.5" />
        </Button>
      </div>
    </div>
  );
}
