import { describe, it, expect, vi } from 'vitest';
import { withTimeout } from './timeout';

describe('withTimeout', () => {
  it('resolves with the value when the promise finishes in time', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 50, 'timed out')).resolves.toBe('ok');
  });

  it('rejects with the timeout message when the promise hangs', async () => {
    vi.useFakeTimers();
    const hanging = new Promise<string>(() => {});
    const result = withTimeout(hanging, 25, 'listing-nav seed timed out');
    const assertion = expect(result).rejects.toThrow('listing-nav seed timed out');
    await vi.advanceTimersByTimeAsync(25);
    await assertion;
    vi.useRealTimers();
  });
});
