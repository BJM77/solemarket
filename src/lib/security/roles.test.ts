import { describe, it, expect } from 'vitest';
import { deriveRole, isEnvSuperAdmin, safeSelfAccountType } from './roles';

const base = { superAdminEmails: ['boss@benched.au'], superAdminUids: ['UID_BOSS'] };

describe('deriveRole', () => {
  it('grants superadmin only from the env allow-lists', () => {
    expect(deriveRole({ ...base, uid: 'x', email: 'Boss@Benched.au' })).toBe('superadmin');
    expect(deriveRole({ ...base, uid: 'UID_BOSS', email: null })).toBe('superadmin');
  });

  it('ignores client-writable isSuperAdmin / isAdmin / role flags (C1)', () => {
    expect(deriveRole({ ...base, uid: 'a', email: 'a@x.com', profile: { isSuperAdmin: true } })).toBe('buyer');
    expect(deriveRole({ ...base, uid: 'a', email: 'a@x.com', profile: { isAdmin: true } })).toBe('buyer');
    expect(deriveRole({ ...base, uid: 'a', email: 'a@x.com', profile: { role: 'superadmin' } })).toBe('buyer');
    expect(deriveRole({ ...base, uid: 'a', email: 'a@x.com', profile: { role: 'admin' } })).toBe('buyer');
  });

  it('never keeps a superadmin claim for someone not on the env list', () => {
    expect(deriveRole({ ...base, uid: 'a', currentClaimRole: 'superadmin', profile: { role: 'superadmin' } })).toBe('buyer');
  });

  it('keeps admin only when a super admin granted it (claim and profile agree)', () => {
    expect(deriveRole({ ...base, uid: 'a', currentClaimRole: 'admin', profile: { role: 'admin' } })).toBe('admin');
    expect(deriveRole({ ...base, uid: 'a', currentClaimRole: 'admin', profile: { role: 'seller' } })).toBe('seller');
  });

  it('derives seller / business / buyer from the profile', () => {
    expect(deriveRole({ ...base, uid: 'a', profile: { accountType: 'seller' } })).toBe('seller');
    expect(deriveRole({ ...base, uid: 'a', profile: { canSell: true } })).toBe('seller');
    expect(deriveRole({ ...base, uid: 'a', profile: { role: 'business' } })).toBe('business');
    expect(deriveRole({ ...base, uid: 'a', profile: null })).toBe('buyer');
  });
});

describe('helpers', () => {
  it('isEnvSuperAdmin is case-insensitive and needs a match', () => {
    expect(isEnvSuperAdmin('z', 'BOSS@benched.au', base.superAdminEmails, base.superAdminUids)).toBe(true);
    expect(isEnvSuperAdmin('z', 'other@benched.au', base.superAdminEmails, base.superAdminUids)).toBe(false);
    expect(isEnvSuperAdmin('z', undefined, [], [])).toBe(false);
  });
  it('safeSelfAccountType only allows buyer/seller', () => {
    expect(safeSelfAccountType('seller')).toBe('seller');
    expect(safeSelfAccountType('buyer')).toBe('buyer');
    expect(safeSelfAccountType('superadmin')).toBeNull();
    expect(safeSelfAccountType({})).toBeNull();
  });
});

describe('bjmack135@gmail.com super admin', () => {
  it('is on the built-in allow-list next to the original owner, case-insensitively', async () => {
    const { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } = await import('@/lib/constants');
    expect(SUPER_ADMIN_EMAILS).toContain('bjmack135@gmail.com');
    expect(SUPER_ADMIN_EMAILS).toContain('bjm4ck13@gmail.com');
    for (const email of ['bjmack135@gmail.com', ' BJMack135@Gmail.com ']) {
      expect(deriveRole({ uid: 'u', email, emailVerified: true, superAdminEmails: SUPER_ADMIN_EMAILS, superAdminUids: SUPER_ADMIN_UIDS })).toBe('superadmin');
    }
  });
  it('an unverified email never grants superadmin', async () => {
    const { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } = await import('@/lib/constants');
    expect(deriveRole({ uid: 'u', email: 'bjmack135@gmail.com', emailVerified: false, superAdminEmails: SUPER_ADMIN_EMAILS, superAdminUids: SUPER_ADMIN_UIDS })).toBe('buyer');
  });
});
