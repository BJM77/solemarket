
'use client';

import React, { useState, type ReactNode } from 'react';
import { cn } from "@/lib/utils/ui";
import { useSidebar } from './sidebar-provider';
import { Button } from '@/components/ui/button';
import { PanelLeftClose, PanelRightClose } from 'lucide-react';

function CollapsibleSidebarLayoutInner({ children, sidebar }: { children: ReactNode, sidebar: ReactNode }) {
  const { isSidebarOpen, setIsSidebarOpen } = useSidebar();
  const [isWideDesktop, setIsWideDesktop] = React.useState(false);

  React.useEffect(() => {
    const check = () => setIsWideDesktop(window.innerWidth >= 1800);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  if (isWideDesktop) {
    // Wide desktop: sidebar is fixed on the left edge so opening/closing NEVER shifts the centered main site
    return (
      <div className="relative min-h-screen w-full">
        <aside
          className={cn(
            'fixed left-0 top-24 bottom-0 bg-card border-r z-30 transition-transform duration-300 ease-in-out w-64 shadow-sm',
            isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          )}
        >
          <div className="flex flex-col h-full overflow-y-auto">
            {sidebar}
          </div>
        </aside>

        <Button
          type="button"
          size="icon"
          variant="outline"
          onClick={() => setIsSidebarOpen((v) => !v)}
          aria-label={isSidebarOpen ? 'Close menu' : 'Open menu'}
          title={isSidebarOpen ? 'Close menu' : 'Open menu'}
          className={cn(
            'fixed top-28 z-30 h-8 w-8 rounded-full bg-background shadow-md border-border transition-all duration-300',
            isSidebarOpen ? 'left-[244px]' : 'left-3'
          )}
        >
          {isSidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
        </Button>

        <div className="flex flex-col w-full min-w-0">
          {children}
        </div>
      </div>
    );
  }

  // Smaller desktop (< 1800px): hidden by default; when opened, shifts content across so all data stays visible
  return (
    <div className="flex min-h-screen w-full overflow-x-auto">
      <aside
        className={cn(
          'relative bg-card border-r z-30 transition-all duration-300 ease-in-out hidden lg:block shrink-0 overflow-hidden',
          isSidebarOpen ? 'w-64' : 'w-0 border-r-0'
        )}
      >
        <div className="flex flex-col h-full w-64 overflow-y-auto">
          {sidebar}
        </div>
      </aside>

      <div className="flex flex-col flex-1 min-w-0 overflow-x-auto relative">
        <Button
          type="button"
          size="icon"
          variant="outline"
          onClick={() => setIsSidebarOpen((v) => !v)}
          aria-label={isSidebarOpen ? 'Close menu' : 'Open menu'}
          title={isSidebarOpen ? 'Close menu' : 'Open menu'}
          className="hidden lg:inline-flex fixed left-3 top-28 z-30 h-8 w-8 rounded-full bg-background shadow-md border-border"
        >
          {isSidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
        </Button>
        {children}
      </div>
    </div>
  );
}


export function CollapsibleSidebarLayout({ children, sidebar }: { children: ReactNode, sidebar: ReactNode }) {
    return (
        <CollapsibleSidebarLayoutInner sidebar={sidebar}>
            {children}
        </CollapsibleSidebarLayoutInner>
    )
}
