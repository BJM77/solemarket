import { describe, expect, it } from 'vitest';
import {
  canShowListingOwnerActions,
  getListingEditHref,
  isListingAdmin,
  isListingOwner,
} from './owner-actions';

const owner = { uid: 'seller-1', email: 'seller@example.com', role: 'user' };
const other = { uid: 'buyer-1', email: 'buyer@example.com', role: 'user' };
const admin = { uid: 'admin-1', email: 'admin@example.com', role: 'admin' };
const superadmin = { uid: 'sa-1', email: 'sa@example.com', role: 'superadmin' };

describe('isListingAdmin', () => {
  it('is false without a user', () => {
    expect(isListingAdmin(null)).toBe(false);
    expect(isListingAdmin(undefined)).toBe(false);
  });

  it('recognises admin and superadmin roles', () => {
    expect(isListingAdmin(admin)).toBe(true);
    expect(isListingAdmin(superadmin)).toBe(true);
    expect(isListingAdmin(owner)).toBe(false);
  });
});

describe('isListingOwner', () => {
  it('is true only when the uid matches the seller', () => {
    expect(isListingOwner(owner, 'seller-1')).toBe(true);
    expect(isListingOwner(other, 'seller-1')).toBe(false);
    expect(isListingOwner(null, 'seller-1')).toBe(false);
    expect(isListingOwner(owner, undefined)).toBe(false);
  });
});

describe('canShowListingOwnerActions', () => {
  const available = { sellerId: 'seller-1', status: 'available' };

  it('is hidden until auth has resolved on the client', () => {
    expect(canShowListingOwnerActions({ authReady: false, user: owner, ...available })).toBe(false);
  });

  it('is hidden for signed-out visitors', () => {
    expect(canShowListingOwnerActions({ authReady: true, user: null, ...available })).toBe(false);
  });

  it('is shown to the listing owner', () => {
    expect(canShowListingOwnerActions({ authReady: true, user: owner, ...available })).toBe(true);
  });

  it('is hidden from other signed-in users', () => {
    expect(canShowListingOwnerActions({ authReady: true, user: other, ...available })).toBe(false);
  });

  it('is shown to an admin or superadmin on someone else’s listing', () => {
    expect(canShowListingOwnerActions({ authReady: true, user: admin, ...available })).toBe(true);
    expect(canShowListingOwnerActions({ authReady: true, user: superadmin, ...available })).toBe(true);
  });

  it('follows the dashboard: no edit or delete on sold or deleted listings', () => {
    expect(canShowListingOwnerActions({ authReady: true, user: owner, sellerId: 'seller-1', status: 'sold' })).toBe(false);
    expect(canShowListingOwnerActions({ authReady: true, user: admin, sellerId: 'seller-1', status: 'sold' })).toBe(false);
    expect(canShowListingOwnerActions({ authReady: true, user: owner, sellerId: 'seller-1', status: 'deleted' })).toBe(false);
  });

  it('is shown for drafts and on-hold listings the owner can still manage', () => {
    expect(canShowListingOwnerActions({ authReady: true, user: owner, sellerId: 'seller-1', status: 'draft' })).toBe(true);
    expect(canShowListingOwnerActions({ authReady: true, user: owner, sellerId: 'seller-1', status: 'on_hold' })).toBe(true);
  });
});

describe('getListingEditHref', () => {
  it('uses the coins sell form for coin listings', () => {
    expect(getListingEditHref({ id: 'c1', category: 'Coins' })).toBe('/coins/sell?edit=c1');
    expect(getListingEditHref({ id: 'c2', storefrontId: 'coins' })).toBe('/coins/sell?edit=c2');
  });

  it('uses the main sell form otherwise', () => {
    expect(getListingEditHref({ id: 'p1', category: 'Collector Cards' })).toBe('/sell/create?edit=p1');
    expect(getListingEditHref({ id: 'p2', category: 'Sneakers' })).toBe('/sell/create?edit=p2');
  });
});
