import { cn } from '@/lib/utils/ui';

/** Simple progress bar (owned / total) in the collection's primary colour. */
export default function SetProgressBar({ owned, total, className }: { owned: number; total: number; className?: string }) {
  const pct = total ? Math.min(100, Math.round((owned / total) * 100)) : 0;
  return (
    <div className={cn('h-2.5 w-full overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={owned} aria-label={`${owned} of ${total} owned`}>
      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}
