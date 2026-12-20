'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Camera, CheckCircle2, Loader2, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';
import {
  runAdminShoeCheckAction,
  type AdminShoeCheckResult,
} from '@/app/actions/admin/shoe-check-review';

interface Props {
  open: boolean;
  onClose: () => void;
  productId?: string;
  title: string;
  brand?: string;
  imageUrls: string[];
  initialResult?: AdminShoeCheckResult | null;
  onSaved?: (result: AdminShoeCheckResult) => void;
}

export function AdminShoeCheckModal({
  open,
  onClose,
  productId,
  title,
  brand,
  imageUrls,
  initialResult = null,
  onSaved,
}: Props) {
  const { user } = useUser();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AdminShoeCheckResult | null>(initialResult);

  useEffect(() => {
    if (initialResult && !result) {
      setResult(initialResult);
    }
  }, [initialResult, result]);

  const runCheck = async () => {
    if (!user || imageUrls.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await runAdminShoeCheckAction(idToken, {
        productId,
        imageUrls,
        title,
        brand,
      });
      if (res.success) {
        setResult(res.data);
        onSaved?.(res.data);
      } else {
        setError(res.error);
      }
    } catch (e: any) {
      setError(e?.message || 'Unexpected error running shoe check.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && !result && !loading) {
      void runCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const riskBadge =
    result?.authenticityRisk === 'high'
      ? { cls: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300', label: 'High Replica Risk' }
      : result?.authenticityRisk === 'medium'
        ? { cls: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300', label: 'Needs Closer Inspection' }
        : { cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', label: 'Low Replica Risk' };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-border bg-background text-foreground p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-black tracking-tight truncate">
                AI Shoe Quality &amp; Authenticity Pre-Check
              </h2>
              <p className="text-xs text-muted-foreground truncate">{title}</p>
            </div>
          </div>
          <Button type="button" size="icon" variant="ghost" onClick={onClose} aria-label="Close" className="h-8 w-8 shrink-0">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-4 items-start">
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              {imageUrls.slice(0, 6).map((url, idx) => (
                <img
                  key={idx}
                  src={url}
                  alt={`${title} photo ${idx + 1}`}
                  className="w-full aspect-square object-cover rounded-lg border border-border bg-muted/30"
                />
              ))}
            </div>
            {result && (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-center space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Condition Score
                </div>
                <div className="text-3xl font-black leading-tight text-primary">
                  {result.conditionScore} <span className="text-sm font-bold text-muted-foreground">/ 10</span>
                </div>
                <div className="text-xs font-bold">{result.conditionLabel}</div>
                <div className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${riskBadge.cls}`}>
                  {result.authenticityRisk === 'low' ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                  {riskBadge.label}
                  {typeof result.authenticityConfidence === 'number' ? ` (${result.authenticityConfidence}%)` : ''}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 text-xs">
            {loading && (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <span className="font-semibold text-center">
                  Inspecting {Math.min(6, imageUrls.length)} photo(s) for condition, stitching, logos, shape &amp; authenticity red flags…
                </span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive font-medium">
                {error}
              </div>
            )}

            {result && !loading && (
              <>
                <div className={`rounded-xl border p-3 ${riskBadge.cls}`}>
                  <div className="font-bold mb-0.5">Authenticity Pre-Check Summary</div>
                  <p>{result.authenticitySummary}</p>
                </div>

                {result.redFlags.length > 0 ? (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-1">
                    <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Potential Replica / Copy Red Flags
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-rose-900 dark:text-rose-200">
                      {result.redFlags.map((flag, idx) => (
                        <li key={idx}>{flag}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-semibold">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    No obvious replica red flags spotted in the uploaded photos.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="font-bold text-foreground">Uppers</div>
                    <p className="text-muted-foreground mt-0.5">{result.conditionBreakdown.uppers}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="font-bold text-foreground">Creasing</div>
                    <p className="text-muted-foreground mt-0.5">{result.conditionBreakdown.creasing}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="font-bold text-foreground">Midsole &amp; Outsole</div>
                    <p className="text-muted-foreground mt-0.5">{result.conditionBreakdown.midsoleOutsole}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="font-bold text-foreground">Interior &amp; Heel</div>
                    <p className="text-muted-foreground mt-0.5">{result.conditionBreakdown.interiorHeel}</p>
                  </div>
                </div>

                {result.authenticityChecklist && result.authenticityChecklist.length > 0 && (
                  <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                    <div className="font-bold text-foreground">Authenticity Inspection Checklist</div>
                    <div className="space-y-1.5">
                      {result.authenticityChecklist.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-foreground">{item.area}</div>
                            <p className="text-[11px] text-muted-foreground">{item.note}</p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              item.status === 'checked_ok'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : item.status === 'flagged'
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300'
                            }`}
                          >
                            {item.status === 'checked_ok'
                              ? 'Checked'
                              : item.status === 'flagged'
                                ? 'Flagged'
                                : 'Not Checked'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!(result.authenticityRisk === 'low' && result.redFlags.length === 0 && (result.authenticityConfidence ?? 0) >= 85) &&
                  result.missingPhotos.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1">
                    <div className="font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <Camera className="h-3.5 w-3.5" />
                      Action Required — Request Additional Photos &amp; Re-Review
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-amber-900 dark:text-amber-200">
                      {result.missingPhotos.map((m, idx) => (
                        <li key={idx}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-xl border border-border bg-muted/40 p-3">
                  <div className="font-bold text-foreground mb-0.5">Recommendation</div>
                  <p className="text-muted-foreground">{result.recommendation}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span>Super-admin AI advisory pre-check from photos only — not a formal authentication guarantee.</span>
                  {result.tokenUsage && (
                    <span className="font-mono bg-muted px-2 py-0.5 rounded">
                      Tokens: {result.tokenUsage.totalTokens.toLocaleString()} ({result.tokenUsage.inputTokens.toLocaleString()} in · {result.tokenUsage.outputTokens.toLocaleString()} out)
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button type="button" size="sm" variant="outline" onClick={() => void runCheck()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Re-run Check
          </Button>
          <Button type="button" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
