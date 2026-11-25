'use client';

import { useSelectedLayoutSegments } from 'next/navigation';
import { isFullScreenScanner } from '@/samcam/lib/camera-view';

/**
 * Renders the basketball site's chrome (announcement bar, header + market
 * ticker, footer, bottom nav) everywhere except the coins and Pokémon storefronts,
 * which have their own header and footer (src/app/coins/layout.tsx, src/app/pokemon/layout.tsx).
 *
 * Uses the active route segment rather than the URL, so it also works on
 * coins.benched.au where "/browse" is internally served from /coins/browse
 * (and pokemon.benched.au, where "/" is served from /pokemon).
 */
export function MainSiteOnly({ children }: { children: React.ReactNode }) {
  const segments = useSelectedLayoutSegments();
  const segment = segments[0];
  if (segment === 'coins' || segment === 'pokemon') return null;
  // Full-screen scanners (SamCam capture) have their own header.
  if (isFullScreenScanner(segments)) return null;
  return <>{children}</>;
}
