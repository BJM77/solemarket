import { describe, it, expect, vi, afterEach } from 'vitest';
import { DetectClient } from './detect-client';

const W = 32, H = 40;
/** Minimal 2D context: a blank light frame. */
const ctx = {
  drawImage: () => {},
  getImageData: () => ({ data: new Uint8ClampedArray(W * H * 4).fill(230) }),
} as unknown as CanvasRenderingContext2D;

class SilentWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  postMessage() { /* never answers: a worker that failed to load */ }
  terminate() { this.terminated = true; }
}

describe('DetectClient', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('falls back to the main thread when the worker never answers, instead of stalling auto capture', async () => {
    vi.stubGlobal('Worker', SilentWorker);
    const w = new SilentWorker();
    const client = new DetectClient(() => w as unknown as Worker, 30);
    expect(client.usingWorker).toBe(true);
    const res = await client.analyse({} as CanvasImageSource, ctx, W, H, 'auto', 'none');
    expect(res.d).toBeDefined();
    expect(client.usingWorker).toBe(false);
    expect(client.workerFailed).toBe(true);
    expect(w.terminated).toBe(true);
    // Later frames go straight to the main thread.
    const again = await client.analyse({} as CanvasImageSource, ctx, W, H, 'auto', 'none');
    expect(again.d.quad).toBeNull();
  });

  it('works without a worker at all', async () => {
    const client = new DetectClient();
    expect(client.usingWorker).toBe(false);
    expect((await client.analyse({} as CanvasImageSource, ctx, W, H, 'auto', 'none')).d.quad).toBeNull();
    expect(client.workerFailed).toBe(false);
  });
});
