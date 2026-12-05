'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Copy,
  Loader2,
  Lock,
  ZoomIn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  CORNERS,
  CORNER_ISSUE_LABELS,
  createInitialCornerState,
  extractCornerCropsFromUrl,
  summarizeCornerInspection,
  type CornerId,
  type CornerInspectionState,
  type CornerIssue,
} from '@/lib/autocard/corner-inspection';

const ISSUE_KEYS: CornerIssue[] = ['whitening', 'rounding', 'fraying', 'ding'];

const ZOOM_PRESETS = [
  { label: 'Tight', fraction: 0.18 },
  { label: 'Standard', fraction: 0.24 },
  { label: 'Wide', fraction: 0.32 },
] as const;

export interface CornerLoupePassProps {
  imageUrl: string;
  onChange?: (state: CornerInspectionState) => void;
}

export default function CornerLoupePass({ imageUrl, onChange }: CornerLoupePassProps) {
  const [zoomFraction, setZoomFraction] = useState<number>(0.24);
  const [crops, setCrops] = useState<Record<CornerId, string> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<CornerInspectionState>(createInitialCornerState);
  const [focusedCorner, setFocusedCorner] = useState<CornerId | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    extractCornerCropsFromUrl(imageUrl, zoomFraction)
      .then((res) => {
        if (active) setCrops(res);
      })
      .catch(() => {
        if (active) {
          setCrops(null);
          setError('Could not crop corners from this image (CORS or image load error).');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [imageUrl, zoomFraction]);

  const updateState = (next: CornerInspectionState) => {
    setState(next);
    onChange?.(next);
  };

  const markClean = (id: CornerId) => {
    const prev = state[id];
    const nextStatus = prev.status === 'clean' ? 'uninspected' : 'clean';
    updateState({
      ...state,
      [id]: { ...prev, status: nextStatus, issues: [] },
    });
  };

  const toggleIssue = (id: CornerId, issue: CornerIssue) => {
    const prev = state[id];
    const has = prev.issues.includes(issue);
    const nextIssues = has ? prev.issues.filter((i) => i !== issue) : [...prev.issues, issue];
    updateState({
      ...state,
      [id]: {
        ...prev,
        status: nextIssues.length > 0 ? 'issue' : 'uninspected',
        issues: nextIssues,
      },
    });
  };

  const markAllClean = () => {
    updateState({
      topLeft: { ...state.topLeft, status: 'clean', issues: [] },
      topRight: { ...state.topRight, status: 'clean', issues: [] },
      bottomLeft: { ...state.bottomLeft, status: 'clean', issues: [] },
      bottomRight: { ...state.bottomRight, status: 'clean', issues: [] },
    });
  };

  const openCornerZoom = (id: CornerId) => {
    const next = focusedCorner === id ? null : id;
    setFocusedCorner(next);
    if (next && !state[id].zoomed) {
      updateState({
        ...state,
        [id]: { ...state[id], zoomed: true },
      });
    }
  };

  const summary = useMemo(() => summarizeCornerInspection(state), [state]);

  const handleCopyNote = async () => {
    if (!summary.listingNote) return;
    try {
      await navigator.clipboard.writeText(summary.listingNote);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const focusedMeta = focusedCorner ? CORNERS.find((c) => c.id === focusedCorner) : null;

  return (
    <div className="space-y-4">
      {/* Top Controls: Zoom Preset + Quick Mark All Clean */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-border p-0.5 text-xs">
          <span className="px-1.5 text-muted-foreground flex items-center gap-1">
            <ZoomIn className="h-3 w-3" />
            Loupe:
          </span>
          {ZOOM_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setZoomFraction(p.fraction)}
              className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                zoomFraction === p.fraction
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={markAllClean}
          className="h-7 text-xs font-semibold"
        >
          <CheckCheck className="h-3.5 w-3.5 mr-1 text-emerald-600" />
          Mark all 4 clean
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Optional Expanded Focus Loupe */}
      {focusedMeta && crops?.[focusedMeta.id] && (
        <div className="rounded-xl border border-primary/30 bg-muted/40 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold">
              Focus Loupe — {focusedMeta.label} ({focusedMeta.shortLabel})
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 text-xs"
              onClick={() => setFocusedCorner(null)}
            >
              Close zoom
            </Button>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-center">
            <img
              src={crops[focusedMeta.id]}
              alt={`${focusedMeta.label} corner zoom`}
              className="w-44 h-44 rounded-lg object-cover border border-border bg-black shrink-0"
            />
            <div className="space-y-2 text-xs">
              <p className="text-muted-foreground">
                <strong className="text-foreground">What to check:</strong> {focusedMeta.tip}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => markClean(focusedMeta.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                    state[focusedMeta.id].status === 'clean'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-background border-border hover:border-emerald-500'
                  }`}
                >
                  ✓ Clean
                </button>
                {ISSUE_KEYS.map((issue) => {
                  const active = state[focusedMeta.id].issues.includes(issue);
                  return (
                    <button
                      key={issue}
                      type="button"
                      onClick={() => toggleIssue(focusedMeta.id, issue)}
                      className={`px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                        active
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {CORNER_ISSUE_LABELS[issue]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2x2 Zoomed Corner Grid */}
      {loading ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <span className="text-xs">Cropping 4 corners...</span>
        </div>
      ) : crops ? (
        <div className="grid grid-cols-2 gap-3">
          {CORNERS.map((meta) => {
            const rec = state[meta.id];
            const borderTone =
              rec.status === 'clean'
                ? 'border-emerald-500/50 bg-emerald-500/5'
                : rec.status === 'issue'
                ? 'border-amber-500/50 bg-amber-500/5'
                : 'border-border bg-muted/30';

            return (
              <div key={meta.id} className={`rounded-xl border p-2.5 space-y-2 ${borderTone}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">{meta.label}</span>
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
                      : meta.shortLabel}
                  </Badge>
                </div>

                <button
                  type="button"
                  onClick={() => openCornerZoom(meta.id)}
                  className="relative block w-full aspect-square rounded-lg overflow-hidden bg-black border border-border group"
                  title={`Zoom ${meta.label}`}
                >
                  <img
                    src={crops[meta.id]}
                    alt={`${meta.label} corner`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                  <span className="absolute bottom-1 right-1 bg-black/70 text-white text-[9px] font-semibold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                    <ZoomIn className="h-2.5 w-2.5" />
                    Inspect
                  </span>
                </button>

                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => markClean(meta.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                      rec.status === 'clean'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-background border-border text-foreground hover:border-emerald-500'
                    }`}
                  >
                    ✓ Clean
                  </button>
                  {ISSUE_KEYS.map((issue) => {
                    const active = rec.issues.includes(issue);
                    return (
                      <button
                        key={issue}
                        type="button"
                        onClick={() => toggleIssue(meta.id, issue)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                          active
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-background border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {CORNER_ISSUE_LABELS[issue]}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Inspection Summary + Copyable Listing Note */}
      <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold">{summary.summaryLine}</div>
          {summary.listingNote && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={handleCopyNote}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 mr-1" />
                  Copy listing note
                </>
              )}
            </Button>
          )}
        </div>
        {summary.listingNote && (
          <p className="text-[11px] text-muted-foreground italic">&ldquo;{summary.listingNote}&rdquo;</p>
        )}
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground pt-1 border-t border-border/60">
          <Lock className="h-3 w-3 shrink-0" />
          <span>You inspect, we record — zero AI guesswork. Saved privately by default.</span>
        </div>
      </div>
    </div>
  );
}
