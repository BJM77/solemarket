/**
 * Map a listing's free-text condition to a schema.org itemCondition.
 * Only genuinely new items count as New: "Used - Like New", "Near Mint", "Excellent", graded
 * or raw cards are all second-hand, so they're Used. Unknown/empty returns undefined (omit).
 */
export function schemaItemCondition(condition?: string | null): string | undefined {
  const c = (condition || '').trim().toLowerCase();
  if (!c) return undefined;
  if (/refurb/.test(c)) return 'https://schema.org/RefurbishedCondition';
  if (/used|pre-?owned|like new|worn|damaged|poor|fair|good|excellent|mint|played|graded|raw/.test(c)) return 'https://schema.org/UsedCondition';
  if (/^(brand )?new\b|deadstock|\bbnib\b|\bds\b|sealed|new with|new \(/.test(c)) return 'https://schema.org/NewCondition';
  return 'https://schema.org/UsedCondition';
}

/**
 * Open Graph `product:condition` value ("new" | "used" | "refurbished") for a listing.
 * Uses the same rules as the JSON-LD itemCondition, so "Near Mint" or a graded card is "used",
 * never "new". Unknown/empty returns undefined (omit the tag).
 */
export function ogProductCondition(condition?: string | null): 'new' | 'used' | 'refurbished' | undefined {
  const schema = schemaItemCondition(condition);
  if (!schema) return undefined;
  if (schema.endsWith('NewCondition')) return 'new';
  if (schema.endsWith('RefurbishedCondition')) return 'refurbished';
  return 'used';
}
