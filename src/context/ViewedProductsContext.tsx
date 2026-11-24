"use client";

import React, { createContext, useContext, useCallback, useMemo, useSyncExternalStore } from "react";

type ViewedProductsContextType = {
    viewedProductIds: string[];
    markAsViewed: (productId: string) => void;
};

const STORAGE_KEY = "viewedProductIds";
const EMPTY: string[] = [];

/*
 * Viewed ids live in a tiny external store, not in provider state. Restoring them
 * from localStorage used to update this context right after the page mounted, while
 * the homepage listing rails were still hydrating; React then threw the rails' server
 * HTML away and showed their skeletons again (the "page blinks and reloads" bug).
 * With useSyncExternalStore each card picks the ids up as it hydrates instead.
 */
let cache: string[] | null = null;
const listeners = new Set<() => void>();

function readIds(): string[] {
    if (cache) return cache;
    try {
        const stored = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
        const parsed = stored ? JSON.parse(stored) : null;
        cache = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : EMPTY;
    } catch (e) {
        console.error("Failed to parse viewedProductIds from localStorage", e);
        cache = EMPTY;
    }
    return cache;
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
        if (e.key === STORAGE_KEY) {
            cache = null;
            listener();
        }
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

function markViewed(productId: string) {
    const prev = readIds();
    if (prev.includes(productId)) return;
    // Limit to last 50 viewed items to prevent localStorage bloat
    cache = [productId, ...prev].slice(0, 50);
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
    } catch {
        /* storage full or blocked: keep the in-memory list */
    }
    listeners.forEach((l) => l());
}

const getServerSnapshot = () => EMPTY;

/** Test helper: forget the in-memory copy so the next read comes from localStorage. */
export function resetViewedProductsCache() {
    cache = null;
}

const ViewedProductsContext = createContext<Pick<ViewedProductsContextType, "markAsViewed"> | undefined>(
    undefined
);

export function ViewedProductsProvider({
    children,
}: {
    children: React.ReactNode;
}) {
    // Stable value: this provider never re-renders its consumers.
    const value = useMemo(() => ({ markAsViewed: markViewed }), []);
    return (
        <ViewedProductsContext.Provider value={value}>
            {children}
        </ViewedProductsContext.Provider>
    );
}

export function useViewedProducts(): ViewedProductsContextType {
    const context = useContext(ViewedProductsContext);
    if (context === undefined) {
        throw new Error(
            "useViewedProducts must be used within a ViewedProductsProvider"
        );
    }
    const viewedProductIds = useSyncExternalStore(subscribe, readIds, getServerSnapshot);
    const markAsViewed = useCallback((id: string) => context.markAsViewed(id), [context]);
    return { viewedProductIds, markAsViewed };
}
