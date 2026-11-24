import { describe, expect, it, vi } from 'vitest';
import { createValueStore } from './value-store';

describe('createValueStore', () => {
  it('keeps the first value as the hydration snapshot and notifies on change', () => {
    const store = createValueStore({ n: 1 });
    const first = store.get();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.set(first);
    expect(listener).not.toHaveBeenCalled();

    const next = { n: 2 };
    store.set(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get()).toBe(next);
    expect(store.getInitial()).toBe(first);

    unsubscribe();
    store.set({ n: 3 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
