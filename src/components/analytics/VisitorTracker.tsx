'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useUser } from '@/firebase';

const VISITOR_ID_KEY = 'benched_visitor_id';
const SESSION_REF_KEY = 'benched_session_ref';

function getOrCreateVisitorId(uid?: string): string {
  if (uid) return `u_${uid}`;
  try {
    const existing = localStorage.getItem(VISITOR_ID_KEY);
    if (existing) return existing;
    const fresh = `v_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 14)}`;
    localStorage.setItem(VISITOR_ID_KEY, fresh);
    return fresh;
  } catch {
    return `v_${Math.random().toString(36).slice(2, 14)}`;
  }
}

function sendPayload(payload: Record<string, any>, useBeacon = false) {
  const json = JSON.stringify(payload);
  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([json], { type: 'application/json' });
      navigator.sendBeacon('/api/analytics/visitor-track', blob);
      return;
    } catch {
      // fall through to fetch
    }
  }
  fetch('/api/analytics/visitor-track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json,
    keepalive: true,
  }).catch(() => {});
}

export function VisitorTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useUser();

  const currentPathRef = useRef<string | null>(null);
  const enteredAtRef = useRef<number>(Date.now());
  const sessionSourceRef = useRef<{
    referrer?: string;
    utmSource?: string;
    fbclid?: string;
    gclid?: string;
  }>({});

  // Capture initial external referrer / UTM once per browser session
  useEffect(() => {
    try {
      const cached = sessionStorage.getItem(SESSION_REF_KEY);
      if (cached) {
        sessionSourceRef.current = JSON.parse(cached);
      } else {
        const sp = new URLSearchParams(window.location.search);
        const initial = {
          referrer: document.referrer || '',
          utmSource: sp.get('utm_source') || '',
          fbclid: sp.get('fbclid') || '',
          gclid: sp.get('gclid') || '',
        };
        sessionSourceRef.current = initial;
        sessionStorage.setItem(SESSION_REF_KEY, JSON.stringify(initial));
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const buildBase = () => ({
    visitorId: getOrCreateVisitorId(user?.uid),
    userLabel: user?.displayName || user?.email || 'Guest',
    isAuthenticated: Boolean(user?.uid),
    device: typeof window !== 'undefined' && window.innerWidth < 768 ? 'Mobile' : 'Desktop',
    ...sessionSourceRef.current,
  });

  // Track page visits + time spent on previous page
  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin')) return;

    const q = searchParams?.get('q')?.trim() || '';
    const fullPath = q ? `${pathname}?q=${encodeURIComponent(q)}` : pathname;

    // Flush duration for the previous page
    if (currentPathRef.current && currentPathRef.current !== fullPath) {
      const durationSec = Math.round((Date.now() - enteredAtRef.current) / 1000);
      sendPayload({
        ...buildBase(),
        path: currentPathRef.current,
        durationSec,
      });
    }

    currentPathRef.current = fullPath;
    enteredAtRef.current = Date.now();

    // Record entry onto new page (and capture ?q= search if present)
    sendPayload({
      ...buildBase(),
      path: fullPath,
      durationSec: 0,
      ...(q ? { searchQuery: q } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams?.get('q'), user?.uid]);

  // Flush time on page when tab is hidden or closed
  useEffect(() => {
    const flush = () => {
      const p = currentPathRef.current;
      if (!p || p.startsWith('/admin')) return;
      const durationSec = Math.round((Date.now() - enteredAtRef.current) / 1000);
      sendPayload(
        {
          ...buildBase(),
          path: p,
          durationSec,
        },
        true
      );
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };

    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  // Capture inline search box queries via custom event
  useEffect(() => {
    const onSearch = (ev: Event) => {
      const q = String((ev as CustomEvent).detail || '').trim();
      if (!q || (currentPathRef.current && currentPathRef.current.startsWith('/admin'))) return;
      sendPayload({
        ...buildBase(),
        path: currentPathRef.current || '/',
        durationSec: Math.round((Date.now() - enteredAtRef.current) / 1000),
        searchQuery: q,
      });
    };
    window.addEventListener('benched:search', onSearch);
    return () => window.removeEventListener('benched:search', onSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  return null;
}
