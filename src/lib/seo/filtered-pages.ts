/**
 * Listing grids (/shoes, /cards, /browse, /brand/<x>) accept filter, search, sort and price
 * params. Those variants show a subset of the same page, so they point their canonical at the
 * clean page and are kept out of the index (noindex, follow: links on them still count).
 * Path pagination (/cards/page/2) has no params and is unaffected.
 */

/** Params that only track where a visit came from: the page is the same, so it stays indexable. */
const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|msclkid|ref|_rsc)$/i;

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

/** True when the URL carries any filter/search/sort/price param with a value. */
export function hasFilterParams(params: SearchParamsRecord | null | undefined): boolean {
  if (!params) return false;
  return Object.entries(params).some(([key, value]) => {
    if (TRACKING_PARAM.test(key)) return false;
    if (Array.isArray(value)) return value.some((v) => String(v).trim() !== '');
    return value !== undefined && String(value).trim() !== '';
  });
}

/** robots metadata for a listing grid: noindex, follow for filtered variants, nothing otherwise. */
export function filteredPageRobots(params: SearchParamsRecord | null | undefined): { index: false; follow: true } | undefined {
  return hasFilterParams(params) ? { index: false, follow: true } : undefined;
}
