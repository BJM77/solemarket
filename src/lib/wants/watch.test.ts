import { describe, it, expect } from 'vitest';
import { planPriceDropAlerts, priceDropText, sanitizeTargetPrice, watchDocId, type ListingWatch } from './watch';

const w = (extra: Partial<ListingWatch> = {}): ListingWatch => ({ id: 'w1', userId: 'buyer', productId: 'p1', lastPrice: 100, alertsEnabled: true, ...extra });
const p = (extra: any = {}) => ({ id: 'p1', price: 80, status: 'available', sellerId: 'seller', title: 'Wemby Prizm', ...extra });

describe('planPriceDropAlerts', () => {
  it('alerts on a drop and moves the baseline', () => {
    const r = planPriceDropAlerts([w()], [p()]);
    expect(r.alerts).toEqual([{ watchId: 'w1', userId: 'buyer', productId: 'p1', fromPrice: 100, toPrice: 80, hitTarget: false }]);
    expect(r.priceUpdates).toEqual([{ watchId: 'w1', lastPrice: 80 }]);
  });
  it('does nothing when the price is unchanged', () => {
    expect(planPriceDropAlerts([w({ lastPrice: 80 })], [p()])).toEqual({ alerts: [], priceUpdates: [] });
  });
  it('follows a price rise without alerting', () => {
    const r = planPriceDropAlerts([w()], [p({ price: 120 })]);
    expect(r.alerts).toEqual([]);
    expect(r.priceUpdates).toEqual([{ watchId: 'w1', lastPrice: 120 }]);
  });
  it('waits for the target price, keeping the old baseline until then', () => {
    const above = planPriceDropAlerts([w({ targetPrice: 70 })], [p({ price: 90 })]);
    expect(above).toEqual({ alerts: [], priceUpdates: [] });
    const hit = planPriceDropAlerts([w({ targetPrice: 70 })], [p({ price: 70 })]);
    expect(hit.alerts[0]).toMatchObject({ fromPrice: 100, toPrice: 70, hitTarget: true });
  });
  it('ignores tiny drops but lets small cuts add up', () => {
    expect(planPriceDropAlerts([w()], [p({ price: 99.8 })]).alerts).toEqual([]);
    expect(planPriceDropAlerts([w()], [p({ price: 99.5 })]).alerts).toHaveLength(1);
  });
  it('skips sold, draft and missing listings, and the seller watching their own', () => {
    expect(planPriceDropAlerts([w()], [p({ status: 'sold' })]).alerts).toEqual([]);
    expect(planPriceDropAlerts([w()], [p({ isDraft: true })]).alerts).toEqual([]);
    expect(planPriceDropAlerts([w()], []).alerts).toEqual([]);
    expect(planPriceDropAlerts([w({ userId: 'seller' })], [p()]).alerts).toEqual([]);
  });
  it('paused watches follow the price silently', () => {
    const r = planPriceDropAlerts([w({ alertsEnabled: false })], [p()]);
    expect(r.alerts).toEqual([]);
    expect(r.priceUpdates).toEqual([{ watchId: 'w1', lastPrice: 80 }]);
  });
  it('sets a baseline when one is missing', () => {
    expect(planPriceDropAlerts([w({ lastPrice: 0 })], [p()])).toEqual({ alerts: [], priceUpdates: [{ watchId: 'w1', lastPrice: 80 }] });
  });
  it('accepts a Map of products', () => {
    expect(planPriceDropAlerts([w()], new Map([['p1', p()]])).alerts).toHaveLength(1);
  });
});

describe('watch helpers', () => {
  it('sanitises target prices', () => {
    expect(sanitizeTargetPrice('49.999')).toBe(50);
    expect(sanitizeTargetPrice('')).toBeNull();
    expect(sanitizeTargetPrice(-1)).toBeNull();
    expect(sanitizeTargetPrice('abc')).toBeNull();
  });
  it('builds a safe doc id', () => {
    expect(watchDocId('uid1', 'abc/../x')).toBe('uid1_abcx');
  });
  it('writes the alert text', () => {
    expect(priceDropText({ watchId: 'w', userId: 'u', productId: 'p', fromPrice: 100, toPrice: 80, hitTarget: false }, 'Wemby Prizm'))
      .toEqual({ title: 'Price drop: Wemby Prizm', message: 'Now $80.00 (was $100.00).' });
    expect(priceDropText({ watchId: 'w', userId: 'u', productId: 'p', fromPrice: 100, toPrice: 70, hitTarget: true }, 'Wemby').title).toBe('Target price hit: Wemby');
  });
});
