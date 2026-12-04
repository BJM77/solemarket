/** "Add a want" form -> saved-search params (pure, unit tested). */
export interface WantForm {
  player: string;
  year: string;
  setName: string;
  parallel: string;
  /** 'any' | 'RAW' | 'PSA' | 'BGS' | 'CGC' | 'SGC' */
  grading: string;
  /** 'any' or a grade like '10' */
  grade: string;
  /** 'any' or a category name */
  category: string;
  maxPrice: string;
  q: string;
}

/** Null when nothing to look for was entered. */
export function buildWantParams(f: WantForm): Record<string, any> | null {
  const t = (s: string) => s.trim();
  const params: Record<string, any> = {};
  if (t(f.player)) params.player = t(f.player);
  if (t(f.setName)) params.setName = t(f.setName);
  if (t(f.parallel)) params.parallel = t(f.parallel);
  if (t(f.q)) params.q = t(f.q);
  const hasSubject = Object.keys(params).length > 0;
  if (/^\d{4}$/.test(t(f.year))) params.year = t(f.year);
  if (f.grading && f.grading !== 'any') params.gradingCompanies = [f.grading];
  if (f.grade && f.grade !== 'any' && f.grading !== 'RAW') params.grades = [f.grade];
  if (f.category && f.category !== 'any') params.category = f.category;
  const max = Number(f.maxPrice);
  if (t(f.maxPrice) && Number.isFinite(max) && max > 0) params.maxPrice = max;
  return hasSubject ? params : null;
}

/** e.g. "2023 Victor Wembanyama Prizm Silver PSA 10 under $500". */
export function wantName(f: WantForm): string {
  const t = (s: string) => s.trim();
  const grading = f.grading && f.grading !== 'any' ? (f.grading === 'RAW' ? 'raw' : `${f.grading}${f.grade !== 'any' ? ` ${f.grade}` : ''}`) : f.grade !== 'any' ? `grade ${f.grade}` : '';
  const max = Number(f.maxPrice);
  const parts = [/^\d{4}$/.test(t(f.year)) ? t(f.year) : '', t(f.player), t(f.setName), t(f.parallel), t(f.q), grading,
    t(f.maxPrice) && max > 0 ? `under $${max}` : ''];
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 80) || 'My want';
}
