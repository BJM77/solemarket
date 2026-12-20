'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Award, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';
import {
  runAdminCardGradeReviewAction,
  type AdminGradeResult,
} from '@/app/actions/admin/grade-card-review';

interface Props {
  open: boolean;
  onClose: () => void;
  productId?: string;
  title: string;
  frontImageUrl: string;
  backImageUrl?: string | null;
  initialResult?: AdminGradeResult | null;
  onSaved?: (result: AdminGradeResult) => void;
}

export function AdminCardGradeModal({
  open,
  onClose,
  productId,
  title,
  frontImageUrl,
  backImageUrl,
  initialResult = null,
  onSaved,
}: Props) {
  const { user } = useUser();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AdminGradeResult | null>(initialResult);

  useEffect(() => {
    if (initialResult && !result) {
      setResult(initialResult);
    }
  }, [initialResult, result]);

  const runCheck = async () => {
    if (!user || !frontImageUrl) return;
    setLoading(true);
    setError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await runAdminCardGradeReviewAction(idToken, {
        productId,
        frontImageUrl,
        backImageUrl,
        title,
      });
      if (res.success) {
        setResult(res.data);
        onSaved?.(res.data);
      } else {
        setError(res.error);
      }
    } catch (e: any) {
      setError(e?.message || 'Unexpected error running grade check.');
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

  const gradeColor =
    (result?.overallGrade ?? 0) >= 9
      ? 'text-emerald-600 dark:text-emerald-400'
      : (result?.overallGrade ?? 0) >= 7
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-border bg-background text-foreground p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Award className="h-5 w-5 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-black tracking-tight truncate">
                AI Grade Check
              </h2>
              <p className="text-xs text-muted-foreground truncate">{title}</p>
            </div>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4 items-start">
          <div className="space-y-2">
            <img
              src={frontImageUrl}
              alt={title}
              className="w-full aspect-[5/7] object-contain rounded-xl border border-border bg-muted/30"
            />
            {result && (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-center">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Potential Grade
                </div>
                <div className={`text-3xl font-black leading-tight ${gradeColor}`}>
                  {result.overallGrade} <span className="text-sm font-bold text-muted-foreground">/ 10</span>
                </div>
                <div className="text-xs font-bold mt-0.5">{result.gradeLabel}</div>
              </div>
            )}
          </div>

          <div className="space-y-3 text-xs">
            {loading && (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <span className="font-semibold">Inspecting raw high-res image for centering, corners, edges &amp; surface…</span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive font-medium">
                {error}
              </div>
            )}

            {result && !loading && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="flex items-center justify-between font-bold">
                      <span>Centering</span>
                      <span className="text-primary">{result.centering.score}/10</span>
                    </div>
                    <div className="text-[11px] font-semibold text-foreground mt-0.5">
                      {result.centering.ratioEstimate}
                    </div>
                    <p className="text-muted-foreground mt-1">{result.centering.notes}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="flex items-center justify-between font-bold">
                      <span>Corners</span>
                      <span className="text-primary">{result.corners.score}/10</span>
                    </div>
                    <p className="text-muted-foreground mt-1">{result.corners.notes}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="flex items-center justify-between font-bold">
                      <span>Edges</span>
                      <span className="text-primary">{result.edges.score}/10</span>
                    </div>
                    <p className="text-muted-foreground mt-1">{result.edges.notes}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                    <div className="flex items-center justify-between font-bold">
                      <span>Surface / Face</span>
                      <span className="text-primary">{result.surface.score}/10</span>
                    </div>
                    <p className="text-muted-foreground mt-1">{result.surface.notes}</p>
                  </div>
                </div>

                {result.surface.majorIssues.length > 0 ? (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-1">
                    <div className="font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Major Surface / Face Issues Spotted
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-amber-900 dark:text-amber-200">
                      {result.surface.majorIssues.map((issue, idx) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-semibold">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    No major scratches, creases, or surface defects spotted on the card face.
                  </div>
                )}

                <div className="rounded-xl border border-border bg-muted/40 p-3">
                  <div className="font-bold text-foreground mb-0.5">Recommendation</div>
                  <p className="text-muted-foreground">{result.recommendation}</p>
                </div>

                <p className="text-[10px] text-muted-foreground">
                  Super-admin AI visual condition estimate from raw photos only — not an official third-party grade.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void runCheck()}
            disabled={loading}
          >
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
