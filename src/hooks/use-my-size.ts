'use client';

import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'benched:my-size';
const CHANGE_EVENT = 'benched:my-size-change';

export const POPULAR_US_SIZES = [
  '7',
  '8',
  '8.5',
  '9',
  '9.5',
  '10',
  '10.5',
  '11',
  '11.5',
  '12',
  '13',
  '14',
] as const;

export function useMySize() {
  const [size, setSizeState] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setSizeState(saved);
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }

    const onSync = () => {
      try {
        setSizeState(window.localStorage.getItem(STORAGE_KEY));
      } catch {
        // ignore
      }
    };
    window.addEventListener(CHANGE_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const setSize = useCallback((next: string | null) => {
    setSizeState(next);
    try {
      if (next) window.localStorage.setItem(STORAGE_KEY, next);
      else window.localStorage.removeItem(STORAGE_KEY);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // ignore
    }
  }, []);

  return { size, setSize, hydrated };
}
