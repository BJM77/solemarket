export const BENCHED_LOGO_ORANGE = '/benchedlogo.png';
export const BENCHED_LOGO_BLACK = '/benched-logo-black.png';
export const BENCHED_LOGO_WHITE = '/benched-logo-white.png';

/** Default Benched wordmarks, including the monochrome pair used between Nov 18 and the orange restore. */
const DEFAULT_WORDMARKS = new Set([
  BENCHED_LOGO_ORANGE,
  BENCHED_LOGO_BLACK,
  BENCHED_LOGO_WHITE,
]);

function logoPath(url?: string | null): string | null {
  if (!url) return null;
  return url.split('?')[0];
}

export function isDefaultBenchedWordmark(url?: string | null): boolean {
  if (!url) return true;
  const path = logoPath(url)!;
  return [...DEFAULT_WORDMARKS].some((asset) => path === asset || path.endsWith(asset));
}

/** @deprecated Use isDefaultBenchedWordmark. Kept so older imports keep working. */
export const isDefaultOrangeLogo = isDefaultBenchedWordmark;

/**
 * Light and dark wordmarks. The default (and the former monochrome defaults)
 * render as the original orange script logo in both modes. Custom uploads are left as-is.
 */
export function resolveSiteLogos(siteLogoUrl?: string | null, logoDarkUrl?: string | null): { light: string; dark: string } {
  if (isDefaultBenchedWordmark(siteLogoUrl)) {
    return { light: BENCHED_LOGO_ORANGE, dark: BENCHED_LOGO_ORANGE };
  }
  const dark = logoDarkUrl && !isDefaultBenchedWordmark(logoDarkUrl) ? logoDarkUrl : siteLogoUrl!;
  return { light: siteLogoUrl!, dark };
}

export type LogoRenderPlan =
  /** One image. `invertInDark` would flip a black wordmark to white; the orange logo must not be inverted. */
  | { kind: 'single'; src: string; invertInDark: boolean }
  /** A custom upload with a separate dark version: both rendered, only the light one preloaded. */
  | { kind: 'pair'; light: string; dark: string };

/**
 * How to draw the logo with as few downloads as possible. The restored default
 * is the original orange wordmark, used as-is in light and dark mode.
 */
export function logoRenderPlan(siteLogoUrl?: string | null, logoDarkUrl?: string | null): LogoRenderPlan {
  const { light, dark } = resolveSiteLogos(siteLogoUrl, logoDarkUrl);
  if (light === dark) return { kind: 'single', src: light, invertInDark: false };
  return { kind: 'pair', light, dark };
}
