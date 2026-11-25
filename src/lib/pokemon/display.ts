import { isTcgListing } from '@/lib/tcg-listings';

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Extra rows for the listing page's specs tab (set, language, rarity, …). */
export function tcgSpecRows(p: Record<string, any> | null | undefined): { label: string; value: string }[] {
  if (!p || !isTcgListing(p)) return [];
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: unknown) => {
    const v = clean(value);
    if (v) rows.push({ label, value: v });
  };
  add('Game', p.game);
  add(p.tcgKind === 'sealed' ? 'Product' : 'Card', p.cardName);
  add('Set', p.setName);
  add('Product type', p.sealedType);
  add('Language', p.language);
  add('Rarity', p.rarity);
  if (p.edition && p.edition !== 'Unlimited') add('Edition', p.edition);
  if (p.tcgKind === 'single') add('Condition', p.condition);
  return rows;
}

