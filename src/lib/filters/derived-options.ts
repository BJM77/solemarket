/**
 * Filter options that build themselves from live listings.
 *
 * The curated lists in ./options keep their order and labels. Any other value
 * sellers have used (e.g. a "Saucony" brand) is cleaned up, de-duplicated
 * case-insensitively, given one tidy label and appended after the curated
 * options in alphabetical order. Pure: shared by the server, the UI and tests.
 */

/** Longest value treated as a real option (longer ones are usually descriptions). */
export const MAX_OPTION_LENGTH = 40;

/** Values that are never useful as a filter option. */
const JUNK_VALUES = new Set([
  'other', 'others', 'n/a', 'na', 'n.a.', 'none', 'null', 'undefined', 'unknown', 'misc',
  'miscellaneous', 'various', 'tbc', 'tba', '-', '--', '?', 'no brand', 'unbranded', 'generic',
]);

/** Short all-caps words kept as written (PSA, BGS, NBA, HGA...). */
const KEEP_CAPS_MAX = 3;

/** Trim and collapse inner whitespace. */
export function tidyOptionValue(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw).replace(/\s+/g, ' ').trim();
}

/** Case- and spacing-insensitive key used to merge spellings of one option. */
export function optionKey(raw: unknown): string {
  return tidyOptionValue(raw).toLowerCase();
}

/** A cleaned value, or '' when it is empty, junk or too long to be an option. */
export function cleanOptionValue(raw: unknown): string {
  const v = tidyOptionValue(raw);
  if (!v || v.length > MAX_OPTION_LENGTH) return '';
  if (JUNK_VALUES.has(v.toLowerCase())) return '';
  if (!/[\p{L}\p{N}]/u.test(v)) return '';
  return v;
}

function isAllLower(s: string) { return s === s.toLowerCase() && s !== s.toUpperCase(); }
function isAllUpper(s: string) { return s === s.toUpperCase() && s !== s.toLowerCase(); }

/** "new balance" / "NEW BALANCE" -> "New Balance"; short acronyms such as "PSA" stay upper case. */
export function titleCaseOption(value: string): string {
  const words = value.split(' ');
  // A whole value in capitals ("NEW BALANCE") is shouting; a lone short one ("HGA") is an acronym.
  const shouting = isAllUpper(value) && words.length > 1;
  return words.map((word) => {
    if (!word) return word;
    if (!shouting && isAllUpper(word) && word.replace(/[^\p{L}]/gu, '').length <= KEEP_CAPS_MAX) return word;
    return word.toLowerCase().replace(/(^|[-/(])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase());
  }).join(' ');
}

/**
 * One label for a group of spellings: the most-used mixed-case spelling
 * ("Nike" over "nike" and "NIKE"), otherwise a title-cased version.
 */
export function bestOptionLabel(spellings: Map<string, number>): string {
  const ranked = [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const mixed = ranked.find(([s]) => !isAllLower(s) && !isAllUpper(s));
  if (mixed) return mixed[0];
  return titleCaseOption(ranked[0][0]);
}

export interface DeriveOptionsInput {
  /** Raw field values from live listings (one entry per listing). */
  values: readonly (string | number | undefined | null)[];
  /** Curated options; values matching these (any case) are not repeated. */
  curated?: readonly string[];
  /** Most extra options to add; the most-listed values win, then they are sorted A-Z. */
  limit?: number;
  /** Extra per-section rule for whether a cleaned value is acceptable. */
  accept?: (value: string) => boolean;
  /** Override the label (e.g. sizes). */
  label?: (best: string) => string;
}

/** New option labels (not in `curated`), alphabetical. */
export function deriveExtraOptions(input: DeriveOptionsInput): string[] {
  const curatedKeys = new Set((input.curated || []).map(optionKey));
  const groups = new Map<string, { spellings: Map<string, number>; total: number }>();
  for (const raw of input.values) {
    const v = cleanOptionValue(raw);
    if (!v) continue;
    if (input.accept && !input.accept(v)) continue;
    const key = v.toLowerCase();
    if (curatedKeys.has(key)) continue;
    let g = groups.get(key);
    if (!g) { g = { spellings: new Map(), total: 0 }; groups.set(key, g); }
    g.spellings.set(v, (g.spellings.get(v) || 0) + 1);
    g.total += 1;
  }
  let entries = [...groups.values()].map((g) => {
    const best = bestOptionLabel(g.spellings);
    return { label: input.label ? input.label(best) : best, total: g.total };
  });
  if (input.limit !== undefined && entries.length > input.limit) {
    entries = entries.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label)).slice(0, input.limit);
  }
  return entries
    .map((e) => e.label)
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }));
}

/** Curated options first (their order and labels), then derived extras not already present. */
export function mergeOptions(curated: readonly string[], extras: readonly string[] | null | undefined): string[] {
  const out = [...curated];
  if (!extras?.length) return out;
  const seen = new Set(out.map(optionKey));
  for (const e of extras) {
    const k = optionKey(e);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}
