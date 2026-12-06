'use client';

import { useMemo, useState } from 'react';
import { Check, Copy, Lamp, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

type QuadrantId = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
type SurfaceIssue = 'light_scratch' | 'deep_scratch' | 'dent' | 'print_line';

interface QuadrantRecord {
  status: 'uninspected' | 'clean' | 'issue';
  issues: SurfaceIssue[];
}

const QUADRANTS: { id: QuadrantId; shortLabel: string; label: string }[] = [
  { id: 'topLeft', shortLabel: 'TL', label: 'Top Left' },
  { id: 'topRight', shortLabel: 'TR', label: 'Top Right' },
  { id: 'bottomLeft', shortLabel: 'BL', label: 'Bottom Left' },
  { id: 'bottomRight', shortLabel: 'BR', label: 'Bottom Right' },
];

const SURFACE_ISSUES: { id: SurfaceIssue; label: string }[] = [
  { id: 'light_scratch', label: 'Light Scratch' },
  { id: 'deep_scratch', label: 'Deep Scratch' },
  { id: 'dent', label: 'Dent / Dimple' },
  { id: 'print_line', label: 'Print Line' },
];

const INITIAL_STATE: Record<QuadrantId, QuadrantRecord> = {
  topLeft: { status: 'uninspected', issues: [] },
  topRight: { status: 'uninspected', issues: [] },
  bottomLeft: { status: 'uninspected', issues: [] },
  bottomRight: { status: 'uninspected', issues: [] },
};

export default function SurfaceLoupePass() {
  const [state, setState] = useState<Record<QuadrantId, QuadrantRecord>>(INITIAL_STATE);
  const [copied, setCopied] = useState(false);

  const markClean = (id: QuadrantId) => {
    setState((prev) => ({
      ...prev,
      [id]: {
        status: prev[id].status === 'clean' ? 'uninspected' : 'clean',
        issues: [],
      },
    }));
  };

  const toggleIssue = (id: QuadrantId, issue: SurfaceIssue) => {
    setState((prev) => {
      const cur = prev[id];
      const has = cur.issues.includes(issue);
      const nextIssues = has ? cur.issues.filter((i) => i !== issue) : [...cur.issues, issue];
      return {
        ...prev,
        [id]: {
          status: nextIssues.length > 0 ? 'issue' : 'uninspected',
          issues: nextIssues,
        },
      };
    });
  };

  const summary = useMemo(() => {
    let checked = 0;
    const issueParts: string[] = [];

    for (const q of QUADRANTS) {
      const rec = state[q.id];
      if (rec.status === 'clean') {
        checked++;
      } else if (rec.status === 'issue') {
        checked++;
        const labels = rec.issues
          .map((i) => SURFACE_ISSUES.find((s) => s.id === i)?.label.toLowerCase() ?? i)
          .join(', ');
        issueParts.push(`${q.shortLabel}: ${labels}`);
      }
    }

    if (checked === 0) {
      return { line: '0/4 surface quadrants checked', note: '' };
    }
    if (issueParts.length === 0) {
      return {
        line: `${checked}/4 surface quadrants checked · Clean under angled light`,
        note: `Seller self-inspection (angled light): ${checked}/4 front surface quadrants checked clean (no visible scratches, dents, or print lines).`,
      };
    }
    return {
      line: `${checked}/4 checked · ${issueParts.join(' · ')}`,
      note: `Seller self-inspection (angled light, ${checked}/4 checked): ${issueParts.join('; ')}.`,
    };
  }, [state]);

  const handleCopy = async () => {
    if (!summary.note) return;
    try {
      await navigator.clipboard.writeText(summary.note);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs flex items-start gap-2.5">
        <Lamp className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-bold text-foreground">Angled-Light Surface Protocol</div>
          <p className="text-muted-foreground leading-snug">
            Flat photos can&apos;t reliably detect micro-scratches, holo print lines, or dimples. Hold your card at a{' '}
            <strong>45° angle under a lamp</strong>, tilt slowly left/right, and mark each quadrant below.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {QUADRANTS.map((q) => {
          const rec = state[q.id];
          const tone =
            rec.status === 'clean'
              ? 'border-emerald-500/50 bg-emerald-500/5'
              : rec.status === 'issue'
              ? 'border-amber-500/50 bg-amber-500/5'
              : 'border-border bg-muted/30';

          return (
            <div key={q.id} className={`rounded-xl border p-3 space-y-2 ${tone}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold">{q.label}</span>
                <Badge
                  variant={
                    rec.status === 'clean'
                      ? 'default'
                      : rec.status === 'issue'
                      ? 'destructive'
                      : 'outline'
                  }
                  className="text-[10px] py-0 px-1.5"
                >
                  {rec.status === 'clean'
                    ? 'Clean'
                    : rec.status === 'issue'
                    ? `${rec.issues.length} noted`
                    : q.shortLabel}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => markClean(q.id)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                    rec.status === 'clean'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-background border-border text-foreground hover:border-emerald-500'
                  }`}
                >
                  ✓ Clean
                </button>
                {SURFACE_ISSUES.map((issue) => {
                  const active = rec.issues.includes(issue.id);
                  return (
                    <button
                      key={issue.id}
                      type="button"
                      onClick={() => toggleIssue(q.id, issue.id)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                        active
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {issue.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold">{summary.line}</div>
          {summary.note && (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 mr-1" />
                  Copy surface note
                </>
              )}
            </Button>
          )}
        </div>
        {summary.note && <p className="text-[11px] text-muted-foreground italic">&ldquo;{summary.note}&rdquo;</p>}
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground pt-1 border-t border-border/60">
          <Lock className="h-3 w-3 shrink-0" />
          <span>Guided human inspection — zero fake AI surface scores.</span>
        </div>
      </div>
    </div>
  );
}
