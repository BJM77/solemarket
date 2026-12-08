/**
 * Next.js 15 sends the Location header twice when an ISR page calls permanentRedirect() on a
 * cache miss (vercel/next.js#82117, #99576). Over HTTP/2 and through the CDN the two values get
 * joined, so a listing's old-slug redirect points at "/cards/a/ID,/cards/a/ID" (or with ", ")
 * and lands on a 404. This turns that joined path back into the single path it repeats.
 *
 * Returns the clean path, or null when the path isn't a repeated pair.
 */
export function collapseDuplicatedPath(pathname: string): string | null {
  if (!pathname.includes(',')) return null;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const parts = decoded.split(/,\s*/);
  if (parts.length < 2) return null;
  const first = parts[0];
  if (!first.startsWith('/') || first.startsWith('//') || first.length < 2) return null;
  if (!parts.every((p) => p === first)) return null;
  return first;
}
