import { describe, it, expect } from 'vitest';
import { serializeJsonLd } from './json-ld';

describe('serializeJsonLd', () => {
  it('escapes literal < characters to prevent </script> breakout', () => {
    const out = serializeJsonLd({
      title: '</script><script>alert(1)</script>',
      nested: { desc: 'a < b' },
    });
    expect(out).not.toContain('<');
    expect(out).toContain('\\u003c/script>');
    expect(JSON.parse(out)).toEqual({
      title: '</script><script>alert(1)</script>',
      nested: { desc: 'a < b' },
    });
  });
});
