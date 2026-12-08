import { describe, expect, it } from 'vitest';
import { collapseDuplicatedPath } from './duplicated-path';

describe('collapseDuplicatedPath', () => {
  const clean = '/cards/2023-24-panini-phoenix-victor-wembanyama-13-paragon-rc/yX5EiUYOQpCyrD4VQOUl';

  it('collapses a comma-joined repeated path (as the CDN sends it)', () => {
    expect(collapseDuplicatedPath(`${clean},${clean}`)).toBe(clean);
  });

  it('collapses the ", " and %20 forms', () => {
    expect(collapseDuplicatedPath(`${clean}, ${clean}`)).toBe(clean);
    expect(collapseDuplicatedPath(`${clean},%20${clean}`)).toBe(clean);
  });

  it('leaves normal paths and real commas alone', () => {
    expect(collapseDuplicatedPath(clean)).toBeNull();
    expect(collapseDuplicatedPath('/cards/a,b/123')).toBeNull();
    expect(collapseDuplicatedPath('/a,/b')).toBeNull();
  });

  it('never returns a protocol-relative or bad path', () => {
    expect(collapseDuplicatedPath('//evil.com,//evil.com')).toBeNull();
    expect(collapseDuplicatedPath('/%E0%A4%A,/x')).toBeNull();
  });
});
