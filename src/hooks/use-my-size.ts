'use client';

import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'benched:my-sizes';
const LEGACY_KEY = 'benched:my-size';
const CHANGE_EVENT = 'benched:my-sizes-change';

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

function readSavedSizes(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    }
    const legacy = window.localStorage.getItem(LEGACY_KEY);
    if (legacy) return [legacy];
  } catch {
    // ignore storage errors
  }
  return [];
}

export function useMySize() {
  const [sizes, setSizesState] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setSizesState(readSavedSizes());
    setHydrated(true);

    const onSync = () => setSizesState(readSavedSizes());
    window.addEventListener(CHANGE_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const setSizes = useCallback((next: string[]) => {
    const unique = Array.from(new Set(next.filter(Boolean)));
    setSizesState(unique);
    try {
      if (unique.length > 0) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(unique));
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      window.localStorage.removeItem(LEGACY_KEY);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // ignore
    }
  }, []);

  const toggleSize = useCallback(
    (s: string) => {
      setSizes(sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s]);
    },
    [sizes, setSizes]
  );

  const clearSizes = useCallback(() => setSizes([]), [setSizes]);

  return { sizes, setSizes, toggleSize, clearSizes, hydrated };
}
