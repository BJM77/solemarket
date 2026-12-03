export const money = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) ? `$${n.toLocaleString('en-AU', { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: 2 })}` : '—';

export const STATUS_LABEL: Record<string, string> = { owned: 'Owned', 'for-sale': 'For sale', sold: 'Sold' };
