import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const rules = readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8');
const storage = readFileSync(join(process.cwd(), 'storage.rules'), 'utf8');

function block(src: string, header: string): string {
  const i = src.indexOf(header);
  expect(i, header).toBeGreaterThan(-1);
  let depth = 0;
  for (let j = src.indexOf('{', i + header.length); j < src.length; j++) {
    if (src[j] === '{') depth++;
    if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  return '';
}

describe('firestore.rules static checks', () => {
  it('users profiles are not publicly readable or listable (H1)', () => {
    const users = block(rules, 'match /users/{userId}');
    expect(users).not.toMatch(/accountType == 'seller'/);
    expect(users).toMatch(/allow get: if isOwner\(userId\) \|\| isAdmin\(\);/);
    expect(users).toMatch(/allow list: if isAdmin\(\);/);
  });
  it('self-profile writes cannot set admin / privilege flags (C1)', () => {
    for (const f of ['isAdmin', 'isSuperAdmin', 'permissions', 'canSell', 'verified', 'isBanned']) {
      expect(rules).toContain(`keepsPriv(d, '${f}')`);
    }
    expect(rules).toMatch(/isSafeSelfProfile\(d\) \{\s*return noPrivilegeEscalation\(d\)/);
  });
  it('listings cannot carry phone numbers or quick-action tokens', () => {
    const products = block(rules, 'match /products/{productId}');
    expect(products).toContain('privateProductKeys()');
    expect(rules).toMatch(/'phoneNumber'[\s\S]*'quickActionToken'/);
  });
  it('security collections are server-only', () => {
    for (const c of ['quick_action_tokens/{id}', 'private_contacts/{uid}', 'security_events/{eventId}', 'system_security/{docId}']) {
      expect(rules).toContain(`match /${c} { allow read, write: if false; }`);
    }
  });
  it('exit-page and outbound-click counters are server-only', () => {
    for (const c of ['analytics_exit_daily/{id}', 'analytics_outbound_daily/{id}']) {
      expect(rules).toContain('match /' + c + ' { allow read, write: if false; }');
    }
  });
  it('keeps the default deny', () => {
    expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  });
});

describe('storage.rules static checks (H3)', () => {
  it('raw scans: no public read, no enumeration, create-only for users', () => {
    const raw = block(storage, 'match /raw/{allPaths=**}');
    expect(raw).not.toMatch(/allow read: if true/);
    expect(raw).toMatch(/allow get: if request.auth != null;/);
    expect(raw).toMatch(/allow create: if request.auth != null && isImage\(\) && isSizeValid\(\);/);
    expect(raw).not.toMatch(/allow write: if request.auth != null && isImage/);
  });
});
