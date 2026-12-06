'use client';

import { useState } from 'react';
import { CheckCircle2, Circle, Lamp, Maximize2, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const BOOTH_STEPS = [
  {
    id: 'distance',
    icon: Maximize2,
    title: 'Tripod height: 25–35 cm above the table',
    detail: 'Adjust height until the card fills ~75% of the on-screen 5:7 guide frame without touching the edges.',
  },
  {
    id: 'level',
    icon: Smartphone,
    title: 'Keep the phone parallel to the card',
    detail: 'Avoid tilting the lens — a flat top-down angle prevents keystone distortion and keeps centering accurate.',
  },
  {
    id: 'lighting',
    icon: Lamp,
    title: 'Use diffused side light + matte dark surface',
    detail: 'Place a desk lamp at ~45° to the side (never directly overhead) to eliminate holo/sleeve glare.',
  },
] as const;

export function PhotoBoothSetupHelper({
  isManual,
  onSwitchToManual,
  onClose,
}: {
  isManual: boolean;
  onSwitchToManual: () => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  const toggle = (id: string) =>
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));

  const doneCount = Object.values(checked).filter(Boolean).length;

  return (
    <div
      className="rounded-xl border border-primary/25 bg-card p-4 space-y-3 shadow-sm"
      data-testid="autocard-booth-setup"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold">Photo Booth &amp; Tripod Setup</span>
          <Badge variant={doneCount === 3 ? 'default' : 'secondary'} className="text-[10px]">
            {doneCount}/3 Ready
          </Badge>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onClose} aria-label="Close booth setup">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {BOOTH_STEPS.map((step) => {
          const Icon = step.icon;
          const isDone = Boolean(checked[step.id]);
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => toggle(step.id)}
              className={`text-left p-2.5 rounded-xl border transition-colors flex items-start gap-2 ${
                isDone
                  ? 'bg-emerald-500/10 border-emerald-500/40'
                  : 'bg-muted/40 border-border hover:border-primary/40'
              }`}
            >
              {isDone ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Circle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="text-xs font-bold flex items-center gap-1">
                  <Icon className="h-3 w-3 text-primary shrink-0" />
                  <span>{step.title}</span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">{step.detail}</p>
              </div>
            </button>
          );
        })}
      </div>

      {!isManual && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-xs">
          <span className="text-muted-foreground">
            Prefer no timer so you can review &amp; retake front/back manually?
          </span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs font-bold" onClick={onSwitchToManual}>
            Switch to Manual (No Timer)
          </Button>
        </div>
      )}
    </div>
  );
}
