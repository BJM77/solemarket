import { sparklinePoints, valueTrend, type ValuePoint } from '@/lib/collection/item';
import { cn } from '@/lib/utils/ui';

/** Tiny trend line of past value checks plus the change since the previous check. */
export default function ValueSparkline({ history, className }: { history: ValuePoint[]; className?: string }) {
  const pts = sparklinePoints(history);
  const trend = valueTrend(history);
  if (pts.length < 2) return null;
  const w = 64, h = 20;
  const min = Math.min(...pts), max = Math.max(...pts);
  const span = max - min || 1;
  const d = pts.map((p, i) => `${(i / (pts.length - 1)) * w},${h - 2 - ((p - min) / span) * (h - 4)}`).join(' ');
  const colour = trend?.direction === 'up' ? 'text-emerald-600' : trend?.direction === 'down' ? 'text-red-600' : 'text-muted-foreground';
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)} data-testid="value-trend">
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={colour} aria-hidden="true">
        <polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      {trend && (
        <span className={cn('text-[11px] font-semibold', colour)}>
          {trend.direction === 'flat' ? 'steady' : `${trend.pct > 0 ? '+' : ''}${trend.pct}%`}
        </span>
      )}
    </span>
  );
}
