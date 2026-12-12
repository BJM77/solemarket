/** In-memory sliding-window counter (per key). Counts events or weights (bytes). */
export class SlidingWindow {
  private hits = new Map<string, { t: number; w: number }[]>();
  private lastSweep = 0;

  /** Sum of weights for key within the window. */
  total(key: string, windowMs: number, now = Date.now()): number {
    const arr = this.prune(key, windowMs, now);
    return arr.reduce((s, h) => s + h.w, 0);
  }

  /** Adds weight, returns the new total within the window. */
  add(key: string, windowMs: number, weight = 1, now = Date.now()): number {
    this.sweep(now);
    const arr = this.prune(key, windowMs, now);
    arr.push({ t: now, w: weight });
    this.hits.set(key, arr);
    return arr.reduce((s, h) => s + h.w, 0);
  }

  /** Adds 1 only if the result stays within limit. */
  tryTake(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    const cur = this.total(key, windowMs, now);
    if (cur >= limit) return false;
    this.add(key, windowMs, 1, now);
    return true;
  }

  reset(prefix?: string) {
    if (!prefix) { this.hits.clear(); return; }
    for (const k of [...this.hits.keys()]) if (k.startsWith(prefix)) this.hits.delete(k);
  }

  size() { return this.hits.size; }

  private prune(key: string, windowMs: number, now: number) {
    const arr = (this.hits.get(key) || []).filter((h) => h.t > now - windowMs);
    if (arr.length) this.hits.set(key, arr); else this.hits.delete(key);
    return arr;
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, arr] of this.hits) if (!arr.length || arr[arr.length - 1].t < now - 3_600_000) this.hits.delete(k);
    // Hard cap so a flood of unique keys can't exhaust memory.
    if (this.hits.size > 50_000) this.hits.clear();
  }
}
