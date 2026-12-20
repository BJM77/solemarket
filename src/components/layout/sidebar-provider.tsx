
'use client';

import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useStoreValue, useValueStore, type ValueStore } from '@/lib/react/value-store';
import { usePathname } from 'next/navigation';

interface SidebarContextType {
    isSidebarOpen: boolean;
    setIsSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
    isHovered: boolean;
    setIsHovered: React.Dispatch<React.SetStateAction<boolean>>;
    isSellingSection: boolean;
    setIsSellingSection: React.Dispatch<React.SetStateAction<boolean>>;
}

// A stable store, not a changing value (see value-store.ts).
const SidebarContext = createContext<ValueStore<SidebarContextType> | undefined>(undefined);

export function useSidebar() {
    const store = useContext(SidebarContext);
    if (!store) {
        throw new Error('useSidebar must be used within a SidebarProvider');
    }
    return useStoreValue(store);
}

export function SidebarProvider({ children }: { children: React.ReactNode }) {
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isHovered, setIsHovered] = useState(false);
    const [isSellingSection, setIsSellingSection] = useState(false);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const isWideDesktop = window.innerWidth >= 1800;
        const saved = localStorage.getItem('benched-sidebar-open');
        if (isWideDesktop) {
            // Wide desktop: start open by default, unless the user explicitly closed it
            setIsSidebarOpen(saved !== null ? saved === 'true' : true);
        } else {
            // Smaller desktop / mobile: start hidden so all screen width is available
            setIsSidebarOpen(false);
        }
    }, []);

    useEffect(() => {
        if (typeof window !== 'undefined' && window.innerWidth >= 1800) {
            localStorage.setItem('benched-sidebar-open', String(isSidebarOpen));
        }
    }, [isSidebarOpen]);

    // This provider will wrap layouts that need a sidebar.
    const value = useMemo(() => ({
        isSidebarOpen,
        setIsSidebarOpen,
        isHovered,
        setIsHovered,
        isSellingSection,
        setIsSellingSection,
    }), [isSidebarOpen, isHovered, isSellingSection]);
    const store = useValueStore<SidebarContextType>(value);

    return (
        <SidebarContext.Provider value={store}>
            {children}
        </SidebarContext.Provider>
    );
}
