import { describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/genkit', () => ({ ai: { generate: vi.fn() } }));

import { friendlyAiError, scanCardImages } from './card-scan-core';
import { getGeminiApiKey } from '@/lib/ai/gemini-key';
import { isTransientAIError } from '@/ai/utils/model-fallback';
import { readIdentifyResponse } from '@/samcam/lib/sync-service';

const IMG = 'data:image/jpeg;base64,/9j/AAAA';
const KEY = { GEMINI_API_KEY: 'k' };

describe('getGeminiApiKey', () => {
  it('reads the keys App Hosting actually provides, GOOGLE_API_KEY last', () => {
    expect(getGeminiApiKey({ GOOGLE_GENAI_API_KEY: 'a', GEMINI_API_KEY: 'b' })).toBe('a');
    expect(getGeminiApiKey({ GEMINI_API_KEY: ' "b" ' })).toBe('b');
    expect(getGeminiApiKey({ GOOGLE_API_KEY: 'c' })).toBe('c');
    expect(getGeminiApiKey({})).toBeNull();
    expect(getGeminiApiKey({ GOOGLE_GENAI_API_KEY: '  ' })).toBeNull();
  });
});

describe('scanCardImages (SamCam auto-fill)', () => {
  it('no key: a clear NO_KEY error instead of empty fields', async () => {
    const r = await scanCardImages(IMG, IMG, { env: {}, generate: vi.fn() });
    expect(r).toMatchObject({ ok: false, code: 'NO_KEY' });
  });
  it('rejects non-image or oversized input before calling the AI', async () => {
    const gen = vi.fn();
    expect(await scanCardImages('hello', null, { env: KEY, generate: gen })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
    expect(await scanCardImages(IMG, 'data:image/jpeg;base64,' + 'A'.repeat(4_000_001), { env: KEY, generate: gen })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
    expect(gen).not.toHaveBeenCalled();
  });
  it('returns the fields and sends both photos', async () => {
    const gen = vi.fn(async () => ({ output: { cardName: 'LeBron James', setName: 'Prizm', cardNumber: '14' } }));
    const r = await scanCardImages(IMG, IMG, { env: KEY, generate: gen as any, models: ['m1'] });
    expect(r).toMatchObject({ ok: true, model: 'm1', data: { cardName: 'LeBron James' } });
    const parts = (gen.mock.calls[0] as any[])[0] as any[];
    expect(parts.filter((p) => p.media).length).toBe(2);
  });
  it('falls through a retired model (404) and a busy one (503) to the next model', async () => {
    const gen = vi.fn(async (_p: any, model: string) => {
      if (model === 'old') throw new Error('[404 Not Found] models/old is not found for API version v1beta');
      if (model === 'busy') throw new Error('[503 Service Unavailable] high demand');
      return { output: { cardName: 'Pikachu' } };
    });
    const r = await scanCardImages(IMG, null, { env: KEY, generate: gen as any, models: ['old', 'busy', 'good'] });
    expect(r).toMatchObject({ ok: true, model: 'good' });
  });
  it('every model failing gives a plain error with no key or stack in it', async () => {
    const gen = vi.fn(async () => { throw new Error('[429 Too Many Requests] RESOURCE_EXHAUSTED quota'); });
    const r = await scanCardImages(IMG, IMG, { env: KEY, generate: gen as any, models: ['a', 'b'] });
    expect(r).toMatchObject({ ok: false, code: 'AI_FAILED' });
    if (!r.ok) expect(r.error).toMatch(/busy|Retry/);
  });
  it('a hung model times out and the next one answers', async () => {
    const gen = vi.fn((_p: any, model: string) => model === 'slow' ? new Promise<any>(() => {}) : Promise.resolve({ output: { cardName: 'X' } }));
    const r = await scanCardImages(IMG, IMG, { env: KEY, generate: gen as any, models: ['slow', 'fast'], timeoutMs: 50, budgetMs: 5_000 });
    expect(r).toMatchObject({ ok: true, model: 'fast' });
  });
  it('no card name in the answer is a failure, not an empty form', async () => {
    const r = await scanCardImages(IMG, IMG, { env: KEY, generate: (async () => ({ output: { cardName: '' } })) as any, models: ['m'] });
    expect(r).toMatchObject({ ok: false, code: 'AI_FAILED' });
  });
  it('friendly errors', () => {
    expect(friendlyAiError(new Error('API key not valid. Please pass a valid API key.'))).toMatch(/Gemini API key/);
    expect(friendlyAiError(new Error('x timed out after 25000ms'))).toMatch(/too long/);
    expect(isTransientAIError(new Error('[404 Not Found] models/gemini-x is not found'))).toBe(true);
    expect(isTransientAIError(new Error('API key not valid'))).toBe(false);
  });
});

describe('readIdentifyResponse (phone side)', () => {
  const res = (status: number, body: any) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  it('the old 200 + identificationSource ERROR reply now counts as a failure', async () => {
    expect(await readIdentifyResponse(res(200, { status: 'NEEDS_REVIEW', identificationSource: 'ERROR' }))).toMatchObject({ ok: false });
  });
  it('shows the server reason', async () => {
    expect(await readIdentifyResponse(res(503, { error: 'AI auto-fill is not set up', identificationSource: 'ERROR' }))).toEqual({ ok: false, error: 'AI auto-fill is not set up' });
    expect(await readIdentifyResponse({ ok: false, status: 502, json: async () => { throw new Error('html'); } })).toMatchObject({ ok: false, error: expect.stringMatching(/HTTP 502/) });
  });
  it('passes good fields through', async () => {
    expect(await readIdentifyResponse(res(200, { cardName: 'A', identificationSource: 'AI_FALLBACK' }))).toEqual({ ok: true, data: { cardName: 'A', identificationSource: 'AI_FALLBACK' } });
  });
});
