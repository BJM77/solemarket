'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Lamp, Loader2, Lock, RotateCcw, Ruler, ScanSearch, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import CornerLoupePass from './CornerLoupePass';
import SurfaceLoupePass from './SurfaceLoupePass';
import {
  computeCenteringMetrics,
  DEFAULT_CENTERING_FRAME,
  detectCardCenteringFromUrl,
  type CenteringFrame,
  type CenteringMetrics,
  type SavedCenteringMeasurement,
} from '@/lib/autocard/centering';

type DragEdge = 'left' | 'right' | 'top' | 'bottom' | null;

export interface CenteringToolProps {
  imageUrl: string;
  cardTitle?: string;
  initialMeasurement?: SavedCenteringMeasurement | null;
  onSave?: (measurement: SavedCenteringMeasurement) => Promise<void> | void;
  onClose?: () => void;
}

export default function CenteringTool({
  imageUrl,
  cardTitle,
  initialMeasurement,
  onSave,
  onClose,
}: CenteringToolProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [analyzing, setAnalyzing] = useState(!initialMeasurement);
  const [saving, setSaving] = useState(false);
  const [frame, setFrame] = useState<CenteringFrame>(
    initialMeasurement?.frame ?? { ...DEFAULT_CENTERING_FRAME }
  );
  const [autoFrame, setAutoFrame] = useState<CenteringFrame | null>(
    initialMeasurement?.frame ?? null
  );
  const [unmeasurableReason, setUnmeasurableReason] = useState<string | null>(null);
  const [manualOverride, setManualOverride] = useState<boolean>(
    initialMeasurement?.manualOverride ?? false
  );
  const [dragEdge, setDragEdge] = useState<DragEdge>(null);
  const [activeTab, setActiveTab] = useState<'centering' | 'corners' | 'surface'>('centering');

  const runAutoDetect = useCallback(async () => {
    setAnalyzing(true);
    setUnmeasurableReason(null);
    try {
      const res = await detectCardCenteringFromUrl(imageUrl);
      setFrame(res.frame);
      setAutoFrame(res.frame);
      setManualOverride(false);
      if (res.status === 'unmeasurable') {
        setUnmeasurableReason(
          res.reason ||
            'No reliable inner border detected (common on full-art or borderless cards). Drag the lines manually or skip.'
        );
      }
    } catch {
      setFrame({ ...DEFAULT_CENTERING_FRAME });
      setUnmeasurableReason(
        'Could not auto-measure this image (CORS or image load issue). Drag the lines manually to measure.'
      );
    } finally {
      setAnalyzing(false);
    }
  }, [imageUrl]);

  useEffect(() => {
    if (!initialMeasurement) {
      runAutoDetect();
    }
  }, [initialMeasurement, runAutoDetect]);

  const showMetrics = !analyzing && (!unmeasurableReason || manualOverride);
  const metrics: CenteringMetrics | null = showMetrics ? computeCenteringMetrics(frame) : null;

  const updateEdgeFromPointer = useCallback(
    (clientX: number, clientY: number, edge: DragEdge) => {
      if (!edge || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const x = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
      const y = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));

      setFrame((prev) => {
        if (edge === 'left') return { ...prev, left: Math.min(x, prev.right - 0.1) };
        if (edge === 'right') return { ...prev, right: Math.max(x, prev.left + 0.1) };
        if (edge === 'top') return { ...prev, top: Math.min(y, prev.bottom - 0.1) };
        return { ...prev, bottom: Math.max(y, prev.top + 0.1) };
      });
      setManualOverride(true);
    },
    []
  );

  const handlePointerDown = (edge: Exclude<DragEdge, null>) => (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragEdge(edge);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragEdge) return;
    updateEdgeFromPointer(e.clientX, e.clientY, dragEdge);
  };

  const handlePointerUp = () => {
    setDragEdge(null);
  };

  const handleSave = async () => {
    if (!onSave || !metrics) return;
    setSaving(true);
    try {
      await onSave({
        frame,
        metrics,
        manualOverride,
        measuredAt: new Date().toISOString(),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Ruler className="h-4 w-4 text-primary" />
            <h3 className="font-bold text-base">Card Loupe</h3>
            {activeTab === 'centering' && manualOverride && (
              <Badge variant="secondary" className="text-[10px]">
                Manual
              </Badge>
            )}
          </div>
          {cardTitle && (
            <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{cardTitle}</p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {activeTab === 'centering' && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={runAutoDetect}
              disabled={analyzing}
              title="Re-run auto detection"
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1" />
              Auto
            </Button>
          )}
          {onClose && (
            <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Pass Switcher: Centering vs 4-Corner Loupe */}
      <div className="flex items-center gap-1 rounded-xl bg-muted/60 p-1 border border-border" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'centering'}
          onClick={() => setActiveTab('centering')}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors ${
            activeTab === 'centering'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Ruler className="h-3.5 w-3.5" />
          Centering
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'corners'}
          onClick={() => setActiveTab('corners')}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors ${
            activeTab === 'corners'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <ScanSearch className="h-3.5 w-3.5" />
          Corners
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'surface'}
          onClick={() => setActiveTab('surface')}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors ${
            activeTab === 'surface'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Lamp className="h-3.5 w-3.5" />
          Surface
        </button>
      </div>

      {activeTab === 'corners' ? (
        <CornerLoupePass imageUrl={imageUrl} />
      ) : activeTab === 'surface' ? (
        <SurfaceLoupePass />
      ) : (
        <>

      {unmeasurableReason && !manualOverride && !analyzing && (
        <div
          className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2"
          role="status"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>{unmeasurableReason}</span>
        </div>
      )}

      {/* Interactive Card Canvas with 4 Draggable Lines */}
      <div className="flex justify-center">
        <div
          ref={containerRef}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-full max-w-[300px] aspect-[5/7] rounded-xl overflow-hidden bg-slate-950 border border-border select-none touch-none"
        >
          <img
            src={imageUrl}
            alt={cardTitle || 'Card for centering'}
            className="w-full h-full object-contain pointer-events-none"
            draggable={false}
          />

          {analyzing && (
            <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center text-white gap-2">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span className="text-xs font-medium">Measuring borders...</span>
            </div>
          )}

          {!analyzing && (
            <>
              {/* Left Line */}
              <div
                role="slider"
                aria-label="Left inner border"
                aria-valuenow={Math.round(frame.left * 100)}
                onPointerDown={handlePointerDown('left')}
                style={{ left: `${frame.left * 100}%` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 w-6 cursor-ew-resize flex justify-center group"
              >
                <div className="w-0.5 h-full bg-emerald-400 shadow-[0_0_4px_rgba(0,0,0,0.8)] group-hover:w-1 transition-all" />
              </div>

              {/* Right Line */}
              <div
                role="slider"
                aria-label="Right inner border"
                aria-valuenow={Math.round(frame.right * 100)}
                onPointerDown={handlePointerDown('right')}
                style={{ left: `${frame.right * 100}%` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 w-6 cursor-ew-resize flex justify-center group"
              >
                <div className="w-0.5 h-full bg-emerald-400 shadow-[0_0_4px_rgba(0,0,0,0.8)] group-hover:w-1 transition-all" />
              </div>

              {/* Top Line */}
              <div
                role="slider"
                aria-label="Top inner border"
                aria-valuenow={Math.round(frame.top * 100)}
                onPointerDown={handlePointerDown('top')}
                style={{ top: `${frame.top * 100}%` }}
                className="absolute left-0 right-0 -translate-y-1/2 h-6 cursor-ns-resize flex items-center group"
              >
                <div className="h-0.5 w-full bg-cyan-400 shadow-[0_0_4px_rgba(0,0,0,0.8)] group-hover:h-1 transition-all" />
              </div>

              {/* Bottom Line */}
              <div
                role="slider"
                aria-label="Bottom inner border"
                aria-valuenow={Math.round(frame.bottom * 100)}
                onPointerDown={handlePointerDown('bottom')}
                style={{ top: `${frame.bottom * 100}%` }}
                className="absolute left-0 right-0 -translate-y-1/2 h-6 cursor-ns-resize flex items-center group"
              >
                <div className="h-0.5 w-full bg-cyan-400 shadow-[0_0_4px_rgba(0,0,0,0.8)] group-hover:h-1 transition-all" />
              </div>
            </>
          )}
        </div>
      </div>

      <p className="text-[11px] text-center text-muted-foreground">
        Drag the <span className="text-emerald-600 font-semibold">green (L/R)</span> and{' '}
        <span className="text-cyan-600 font-semibold">cyan (T/B)</span> lines to align with the inner border.
      </p>

      {/* Deterministic Readout */}
      {metrics && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-muted/60 border border-border p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                Left / Right
              </div>
              <div className="text-base font-black mt-0.5">{metrics.lrLabel}</div>
            </div>
            <div className="rounded-xl bg-muted/60 border border-border p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                Top / Bottom
              </div>
              <div className="text-base font-black mt-0.5">{metrics.tbLabel}</div>
            </div>
          </div>
          <div className="rounded-xl bg-primary/10 border border-primary/20 p-2.5 text-center space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-primary font-semibold">
              Front Centering Range (Centering Only)
            </div>
            <div className="text-sm font-bold text-foreground">{metrics.centeringRange}</div>
            <div className="text-[10px] text-muted-foreground">
              Back centering, corners, edges, and surface are not measured.
            </div>
          </div>
        </div>
      )}

      {/* Privacy guardrail + Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pt-2 border-t border-border">
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Lock className="h-3 w-3 shrink-0" />
          <span>Centering only (not a full grade). Saved privately by default.</span>
        </div>
        <div className="flex items-center gap-2 self-end sm:self-auto">
          {autoFrame && manualOverride && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setFrame(autoFrame);
                setManualOverride(false);
              }}
            >
              Reset
            </Button>
          )}
          {onSave && (
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={saving || !metrics}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
              ) : (
                <Check className="h-3.5 w-3.5 mr-1" />
              )}
              Save Centering
            </Button>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
