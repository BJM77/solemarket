'use client';

import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { createValueStore, useStoreValue, useValueStore, type ValueStore } from '@/lib/react/value-store';

interface MobileNavContextType {
  isPinned: boolean;
  setIsPinned: (value: boolean) => void;
  isVisible: boolean; // For scroll-based showing/hiding when unpinned
  /** Set by a listing detail page so the centre nav button becomes Buy. */
  buyAction: BuyAction | null;
  setBuyAction: (action: BuyAction | null) => void;
}

export interface BuyAction {
  onBuy: () => void;
  disabled: boolean;
  /** When set (owner viewing own listing), centre button becomes EDIT linking here. */
  editHref?: string;
}

// A stable store, not a changing value: this updates on scroll, and a context change
// re-renders un-hydrated Suspense boundaries from scratch (see value-store.ts).
const MobileNavContext = createContext<ValueStore<MobileNavContextType>>(createValueStore<MobileNavContextType>({
  isPinned: false,
  setIsPinned: () => {},
  isVisible: true,
  buyAction: null,
  setBuyAction: () => {},
}));

export const MobileNavProvider = ({ children }: { children: React.ReactNode }) => {
  const [isPinned, setIsPinned] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [buyAction, setBuyAction] = useState<BuyAction | null>(null);
  const [lastScrollY, setLastScrollY] = useState(0);

  useEffect(() => {
    // Check local storage for user preference
    const saved = localStorage.getItem('benched_bottom_nav_pinned');
    if (saved !== null) {
      setIsPinned(saved === 'true');
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('benched_bottom_nav_pinned', String(isPinned));
    
    if (isPinned) {
      setIsVisible(true);
      return;
    }

    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      // Scroll down -> hide (if scrolled past 50px)
      // Scroll up -> show
      if (currentScrollY > lastScrollY && currentScrollY > 50) {
        setIsVisible(false);
      } else {
        setIsVisible(true);
      }
      setLastScrollY(currentScrollY);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isPinned, lastScrollY]);

  const value = useMemo(() => ({ isPinned, setIsPinned, isVisible, buyAction, setBuyAction }), [isPinned, isVisible, buyAction]);
  const store = useValueStore<MobileNavContextType>(value);

  return (
    <MobileNavContext.Provider value={store}>
      {children}
    </MobileNavContext.Provider>
  );
};

export const useMobileNav = () => useStoreValue(useContext(MobileNavContext));
