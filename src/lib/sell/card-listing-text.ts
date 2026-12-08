/**
 * Listing title and description for a trading card, built only from what the seller entered
 * in the sell form. Nothing is guessed or added: a field the seller left empty is left out.
 */

export type CardListingFields = {
  year?: string | number | null;
  /** "Manufacturer / Set" in the form, e.g. "Panini Prizm". */
  brand?: string | null;
  player?: string | null;
  cardNumber?: string | null;
  /** Parallel or variant, e.g. "Silver", "Red Wave /149". */
  parallel?: string | null;
  gradingCompany?: string | null;
  grade?: string | null;
  certNumber?: string | null;
  condition?: string | null;
};

const clean = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();

function yearText(v: CardListingFields['year']): string {
  const y = clean(v);
  return /^\d{4}(-\d{2,4})?$/.test(y) ? y : '';
}

function cardNumberText(v: unknown): string {
  const n = clean(v).replace(/^#+\s*/, '');
  return n ? `#${n}` : '';
}

/** "PSA 10" for a graded card; empty for raw/ungraded or when the grade is missing. */
export function gradeLabel(f: Pick<CardListingFields, 'gradingCompany' | 'grade'>): string {
  const company = clean(f.gradingCompany);
  const grade = clean(f.grade);
  if (!company || /^(raw|none|ungraded|other)$/i.test(company) || !grade) return '';
  return `${company} ${grade}`;
}

const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Join parts, skipping empties and any part already said as whole words earlier (brand "Panini" inside set "Panini Prizm"). */
function joinUnique(parts: string[]): string {
  const out: string[] = [];
  for (const part of parts.map(clean).filter(Boolean)) {
    const said = new RegExp(`(^|\\s)${escapeRe(part)}(?=\\s|$)`, 'i');
    if (said.test(out.join(' '))) continue;
    out.push(part);
  }
  return out.join(' ');
}

/**
 * "2023 Panini Prizm Victor Wembanyama #136 Silver PSA 10".
 * Returns '' until the seller has entered at least the player, or a year and set.
 */
export function buildCardTitle(f: CardListingFields): string {
  const year = yearText(f.year);
  const set = clean(f.brand);
  const player = clean(f.player);
  if (!player && !(year && set)) return '';
  return joinUnique([year, set, player, cardNumberText(f.cardNumber), clean(f.parallel), gradeLabel(f)]).slice(0, 140);
}

/**
 * A factual description listing the card's details, one per line, from the seller's own fields.
 * Returns '' when there's nothing to say beyond the title.
 */
export function buildCardDescription(f: CardListingFields): string {
  const lines: string[] = [];
  const year = yearText(f.year);
  const set = clean(f.brand);
  const player = clean(f.player);
  const number = cardNumberText(f.cardNumber);
  const parallel = clean(f.parallel);
  const grade = gradeLabel(f);
  const cert = clean(f.certNumber);
  const condition = clean(f.condition);
  if (player) lines.push(`Player: ${player}`);
  if (year) lines.push(`Year: ${year}`);
  if (set) lines.push(`Set: ${set}`);
  if (number) lines.push(`Card number: ${number}`);
  if (parallel) lines.push(`Parallel / variant: ${parallel}`);
  if (grade) lines.push(`Graded: ${grade}${cert ? ` (cert ${cert.replace(/^#+/, '#')})` : ''}`);
  else if (condition) {
    const raw = !clean(f.gradingCompany) || /^raw$/i.test(clean(f.gradingCompany));
    lines.push(`Condition: ${condition}${raw ? ' (raw, ungraded)' : ''}`);
  }
  if (lines.length < 2) return '';
  const title = buildCardTitle(f);
  return [title ? `${title}.` : '', ...lines.map((l) => `• ${l}`)].filter(Boolean).join('\n');
}

/**
 * Text to put in a field: the generated text when the field is empty or still holds what was
 * generated last time (the seller hasn't edited it); otherwise null, so seller edits are kept.
 */
export function autoFillValue(current: string | null | undefined, lastGenerated: string | null | undefined, next: string): string | null {
  const now = clean(current);
  if (!next) return null;
  if (now && now !== clean(lastGenerated)) return null;
  return now === clean(next) ? null : next;
}

/** Year and set are required for a basketball/sports card listing (not coins or TCG). */
export function missingCardBasics(f: Pick<CardListingFields, 'year' | 'brand'>): ('year' | 'brand')[] {
  const missing: ('year' | 'brand')[] = [];
  const y = Number(String(f.year ?? '').slice(0, 4));
  if (!Number.isFinite(y) || y < 1900 || y > new Date().getFullYear() + 1) missing.push('year');
  if (!clean(f.brand)) missing.push('brand');
  return missing;
}
