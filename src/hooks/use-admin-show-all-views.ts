'use client';

import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'benched:admin-show-all-views';
const CHANGE_EVENT = 'benched:admin-show-all-views-change';

/**
 * Super-admin preference toggle: when enabled, shows listing view counts
 * on every listing card across the site (not just the admin's own listings).
 */
export function useAdminShowAllViews() {
  const [showAllViews, setShowAllViewsState] = useState(false);

  useEffect(() => {
    try {
      setShowAllViewsState(window.localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      // ignore storage errors
    }

    const sync = () => {
      try {
        setShowAllViewsState(window.localStorage.getItem(STORAGE_KEY) === '1');
      } catch {
        // ignore
      }
    };
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setShowAllViews = useCallback((next: boolean) => {
    setShowAllViewsState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // ignore
    }
  }, []);

  return { showAllViews, setShowAllViews };
}
