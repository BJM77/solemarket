import type { Background, CalibratedMatColor } from './detect';
import { analyseFrame, type FrameAnalysis } from './frame-analysis';
import type { Sleeve } from './sleeve';
import type { Roi } from './ghost-guide';
import { MotionMeter } from './quality';

export interface WorkerRequest { id: number; w: number; h: number; bg: Background; sleeve: Sleeve; roi?: Roi | null; mat?: CalibratedMatColor | null; buffer?: ArrayBuffer; bitmap?: ImageBitmap }
export type WorkerResponse = { id: number; ok: true; result: FrameAnalysis } | { id: number; ok: false; error: string };

/**
 * Runs frame analysis in a Web Worker (ImageBitmap + OffscreenCanvas where supported,
 * otherwise a transferred ImageData buffer). Falls back to the main thread when Workers
 * are unavailable or the worker fails, so results are always the same function's output.
 */
export class DetectClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, (r: FrameAnalysis | null) => void>();
  private useBitmap = false;
  /** Set when the worker failed and analysis moved to the main thread. */
  workerFailed = false;
  private motion = new MotionMeter(); // main-thread fallback only (the worker keeps its own)
  private answered = false; // first reply received (the first one waits longer: the worker script may still be loading)
  constructor(factory?: () => Worker, private timeoutMs = 2000) {
    try {
      if (typeof Worker !== 'undefined' && factory) {
        this.worker = factory();
        this.useBitmap = typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function';
        this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
          this.answered = true;
          const cb = this.pending.get(ev.data.id); this.pending.delete(ev.data.id);
          cb?.(ev.data.ok ? ev.data.result : null);
        };
        this.worker.onerror = () => this.fallback();
      }
    } catch { this.worker = null; }
  }

  get usingWorker() { return !!this.worker; }

  private fallback() {
    if (this.worker) this.workerFailed = true;
    this.worker?.terminate(); this.worker = null;
    this.pending.forEach((cb) => cb(null)); this.pending.clear();
  }

  /** Analyse one video frame. `ctx` is the main-thread analysis canvas (used for the buffer path and fallback). */
  async analyse(video: CanvasImageSource, ctx: CanvasRenderingContext2D, w: number, h: number, bg: Background, sleeve: Sleeve, roi?: Roi | null, mat?: CalibratedMatColor | null): Promise<FrameAnalysis> {
    if (this.worker) {
      const id = ++this.seq;
      try {
        let msg: WorkerRequest, transfer: Transferable[];
        if (this.useBitmap) {
          const bitmap = await createImageBitmap(video as ImageBitmapSource);
          msg = { id, w, h, bg, sleeve, roi, mat, bitmap }; transfer = [bitmap];
        } else {
          ctx.drawImage(video, 0, 0, w, h);
          const buffer = ctx.getImageData(0, 0, w, h).data.buffer as ArrayBuffer;
          msg = { id, w, h, bg, sleeve, roi, mat, buffer }; transfer = [buffer];
        }
        // A worker that never answers (failed to load, crashed silently) would freeze auto
        // capture for good, so give up on it after a timeout and analyse on the main thread.
        const res = await new Promise<FrameAnalysis | null>((resolve) => {
          const timer = setTimeout(() => { if (this.pending.delete(id)) { resolve(null); this.fallback(); } }, this.answered ? this.timeoutMs : this.timeoutMs * 3);
          this.pending.set(id, (r) => { clearTimeout(timer); resolve(r); });
          this.worker!.postMessage(msg, transfer);
        });
        if (res) return res;
        if (this.useBitmap) { this.useBitmap = false; } // e.g. OffscreenCanvas 2D missing: retry with buffers next frame
      } catch { this.useBitmap = false; }
    }
    ctx.drawImage(video, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const res = analyseFrame(px, w, h, bg, sleeve, roi, mat);
    res.motion = this.motion.update(px, w, h);
    return res;
  }

  dispose() { this.worker?.terminate(); this.worker = null; this.pending.forEach((cb) => cb(null)); this.pending.clear(); }
}
