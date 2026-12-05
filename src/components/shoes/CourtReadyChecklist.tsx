'use client';

import { useState } from 'react';
import { CheckCircle2, Circle, ShieldCheck, Camera } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export interface CourtReadyState {
  courtSurface: 'indoor_only' | 'mixed' | 'outdoor';
  tractionRating: '10/10' | '9/10' | '8/10' | '7/10 or lower';
  hasOriginalBox: boolean;
  proofShots: {
    sideProfile: boolean;
    outsoleTread: boolean;
    sizeTag: boolean;
    heelDrag: boolean;
  };
}

const DEFAULT_STATE: CourtReadyState = {
  courtSurface: 'indoor_only',
  tractionRating: '9/10',
  hasOriginalBox: true,
  proofShots: {
    sideProfile: false,
    outsoleTread: false,
    sizeTag: false,
    heelDrag: false,
  },
};

const PROOF_SHOT_ITEMS: { key: keyof CourtReadyState['proofShots']; label: string; hint: string }[] = [
  { key: 'sideProfile', label: 'Side Profile', hint: 'Clean lateral shot of both shoes' },
  { key: 'outsoleTread', label: 'Outsole Traction', hint: 'Clear bottom tread photo (most important for hoopers)' },
  { key: 'sizeTag', label: 'Inside Size Tag', hint: 'US / EU / CM tag + SKU for authenticity' },
  { key: 'heelDrag', label: 'Heel & Collar', hint: 'Back heel drag & inner sockliner wear' },
];

export function CourtReadyChecklist({
  onChange,
}: {
  onChange?: (state: CourtReadyState) => void;
}) {
  const [state, setState] = useState<CourtReadyState>(DEFAULT_STATE);

  const update = (next: CourtReadyState) => {
    setState(next);
    onChange?.(next);
  };

  const toggleShot = (key: keyof CourtReadyState['proofShots']) => {
    update({
      ...state,
      proofShots: { ...state.proofShots, [key]: !state.proofShots[key] },
    });
  };

  const completedShots = Object.values(state.proofShots).filter(Boolean).length;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-600" />
          <h3 className="font-bold text-base">Court-Ready Condition & Proof Shots</h3>
        </div>
        <Badge variant={completedShots === 4 ? 'default' : 'secondary'} className="text-xs">
          {completedShots}/4 Proof Shots Ready
        </Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Court Surface
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['indoor_only', 'Indoor Only'],
                ['mixed', 'Indoor / Outdoor'],
                ['outdoor', 'Outdoor'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => update({ ...state, courtSurface: val })}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  state.courtSurface === val
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Outsole Traction
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['10/10', '9/10', '8/10', '7/10 or lower'] as const).map((rating) => (
              <button
                key={rating}
                type="button"
                onClick={() => update({ ...state, tractionRating: rating })}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  state.tractionRating === rating
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {rating}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Original Box
          </div>
          <div className="flex gap-1.5">
            {[
              [true, 'OG Box Included'],
              [false, 'No Box'],
            ].map(([val, label]) => (
              <button
                key={String(val)}
                type="button"
                onClick={() => update({ ...state, hasOriginalBox: Boolean(val) })}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  state.hasOriginalBox === val
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {label as string}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="pt-2 border-t border-border">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mb-2">
          <Camera className="h-3.5 w-3.5" />
          Recommended 4-Shot Proof Checklist (builds instant buyer trust):
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {PROOF_SHOT_ITEMS.map((item) => {
            const checked = state.proofShots[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleShot(item.key)}
                className={`text-left p-2.5 rounded-xl border transition-colors flex items-start gap-2 ${
                  checked
                    ? 'bg-emerald-500/10 border-emerald-500/40'
                    : 'bg-muted/40 border-border hover:border-primary/40'
                }`}
              >
                {checked ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <Circle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-xs font-bold">{item.label}</div>
                  <div className="text-[10px] text-muted-foreground leading-snug">{item.hint}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
