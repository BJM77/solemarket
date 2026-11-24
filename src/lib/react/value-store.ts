'use client';

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

/**
 * Share a provider's value through a stable store instead of a changing context value.
 *
 * Why: React can't see inside a server-rendered Suspense boundary that hasn't hydrated
 * yet, so ANY context value change above it (cart restored from localStorage, the
 * Firebase SDK finishing loading, a scroll-driven nav state) makes React throw that
 * boundary's server HTML away and show its fallback until it can render it again.
 * On the homepage that swapped the listing rails back to skeletons for a moment:
 * the "site opens, goes blank, then reloads" blink.
 *
 * The context value here is a store object that never changes, so providers can update
 * as often as they like without touching un-hydrated boundaries. Consumers read it with
 * useSyncExternalStore: mounted consumers re-render on change, and a consumer that
 * hydrates later starts from the value the server rendered and then catches up.
 */
export interface ValueStore<T> {
  get: () => T;
  /** The value from the provider's first render (matches the server HTML). */
  getInitial: () => T;
  subscribe: (listener: () => void) => () => void;
  set: (value: T) => void;
}

export function createValueStore<T>(initial: T): ValueStore<T> {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    getInitial: () => initial,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (value) => {
      if (Object.is(value, current)) return;
      current = value;
      listeners.forEach((l) => l());
    },
  };
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** In a provider: a stable store that always holds the latest `value`. */
export function useValueStore<T>(value: T): ValueStore<T> {
  const ref = useRef<ValueStore<T> | null>(null);
  if (ref.current === null) ref.current = createValueStore(value);
  const store = ref.current;
  useIsomorphicLayoutEffect(() => {
    store.set(value);
  }, [store, value]);
  return store;
}

/** In a consumer: the store's current value (re-renders when it changes). */
export function useStoreValue<T>(store: ValueStore<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.getInitial);
}
