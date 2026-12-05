import { describe, expect, it } from 'vitest';
import { isChunkLoadError } from './ErrorBoundary';

describe('isChunkLoadError', () => {
  it('recognises stale-deploy chunk failures', () => {
    const e = new Error('Loading chunk 2035 failed.\n(error: https://benched.au/_next/static/chunks/2035-abc.js)');
    e.name = 'ChunkLoadError';
    expect(isChunkLoadError(e)).toBe(true);
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /x.js'))).toBe(true);
  });
  it('ignores ordinary errors', () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});
