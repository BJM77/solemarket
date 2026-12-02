/**
 * Trim text for meta descriptions without cutting mid-word or mid-sentence where possible.
 * Prefers ending at a sentence boundary; otherwise ends on a whole word (no ellipsis).
 */
export function metaDescription(text: string | undefined | null, max = 160): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const slice = clean.slice(0, max);
  const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (sentenceEnd >= max * 0.5) return slice.slice(0, sentenceEnd + 1);
  // Search engines and share cards add their own ellipsis; ours made og:description look cut off.
  const whole = /\s/.test(clean.charAt(max)) ? slice : slice.replace(/\s+\S*$/, '');
  return whole.replace(/[\s,;:–(-]+$/, '');
}

/** Category landing page for breadcrumbs (indexable, not a disallowed ?query URL). */
export function sectionPathForCategory(section: string): string {
  return section === 'cards' ? '/cards' : section === 'coins' ? '/coins' : '/shoes';
}
