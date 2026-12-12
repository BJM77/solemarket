'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { isIgnoredPath } from '@/lib/analytics/exit-tracking';

const ENDPOINT = '/api/analytics/exit';
const MAX_OUTBOUND_PER_PAGE = 20;

function sessionId(): string {
  try {
    let id = sessionStorage.getItem('benched:sid');
    if (!id) {
      id = (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, '');
      sessionStorage.setItem('benched:sid', id);
    }
    return id;
  } catch { return 'nosession' + Math.random().toString(36).slice(2, 10); }
}

function beacon(payload: Record<string, unknown>) {
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
    } else {
      fetch(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
    }
  } catch { /* analytics must never break the page */ }
}

/**
 * First-party, cookie-free exit-page and outbound-click tracker. Sends one "exit" beacon per
 * page view when the visitor leaves or hides the page, and one "outbound" beacon per click on an
 * external link. Admin pages are never tracked.
 */
export function ExitTracker() {
  const pathname = usePathname() || '/';
  const outboundCount = useRef(0);

  useEffect(() => {
    if (isIgnoredPath(pathname)) return;
    let sent = false;
    let visibleSince = document.visibilityState === 'visible' ? Date.now() : 0;
    let visibleMs = 0;
    let maxScroll = 0;
    let raf = 0;
    outboundCount.current = 0;

    const measureScroll = () => {
      raf = 0;
      const doc = document.documentElement;
      const total = Math.max(doc.scrollHeight, 1);
      const pct = Math.round(((window.scrollY + window.innerHeight) / total) * 100);
      if (pct > maxScroll) maxScroll = Math.min(100, pct);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(measureScroll); };
    measureScroll();

    const sendExit = () => {
      if (sent) return;
      sent = true;
      if (visibleSince) visibleMs += Date.now() - visibleSince;
      let referrerHost = '';
      try { referrerHost = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* ignore */ }
      if (referrerHost === location.hostname) referrerHost = '';
      beacon({
        type: 'exit', path: pathname, referrerHost,
        durationSec: Math.round(visibleMs / 1000), maxScrollPct: maxScroll, sessionId: sessionId(),
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (visibleSince) { visibleMs += Date.now() - visibleSince; visibleSince = 0; }
        sendExit();
      } else if (!visibleSince) {
        visibleSince = Date.now();
      }
    };
    const onOutbound = (ev: MouseEvent) => {
      if (ev.type === 'auxclick' && ev.button !== 1) return;
      const a = (ev.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      let u: URL;
      try { u = new URL(a.href, location.href); } catch { return; }
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.hostname === location.hostname) return;
      if (outboundCount.current >= MAX_OUTBOUND_PER_PAGE) return;
      outboundCount.current += 1;
      beacon({ type: 'outbound', path: pathname, targetHost: u.hostname, targetPath: u.pathname || '/' });
      const gtag = (window as unknown as { gtag?: (...a: unknown[]) => void }).gtag;
      if (typeof gtag === 'function') gtag('event', 'outbound_click', { link_domain: u.hostname, link_path: u.pathname, page_path: pathname });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', sendExit);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('click', onOutbound, true);
    document.addEventListener('auxclick', onOutbound, true);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', sendExit);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('click', onOutbound, true);
      document.removeEventListener('auxclick', onOutbound, true);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [pathname]);

  return null;
}
