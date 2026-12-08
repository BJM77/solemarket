import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { MySizeBar } from './MySizeBar';

describe('MySizeBar', () => {
  it('is in the server HTML before saved sizes load, so it does not pop in and shift the grid', () => {
    const html = renderToStaticMarkup(<MySizeBar />);
    expect(html).toContain('Filter shoes by your saved sizes');
    expect(html).toContain('Select Your Shoe Size(s)');
  });
});
