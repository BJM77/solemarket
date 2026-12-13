import { describe, it, expect } from 'vitest';
import {
  buildBatchDefaults,
  checkReadyForReview,
  describeCameraError,
  isCameraPermissionError,
  mirroredSlotMap,
  nextCaptureSide,
  pairFrontsAndBacks,
  parseBatchPrice,
  priceAfterPackageChange,
  slotCountFor,
  slotsToSave,
  summarizeSaveOutcomes,
} from './four-up-flow';

const slots = (...n: number[]) => n.map((slot) => ({ slot }));

describe('capture order', () => {
  it('fronts lead to backs, backs finish capture', () => {
    expect(nextCaptureSide('front')).toBe('back');
    expect(nextCaptureSide('back')).toBeNull();
  });
  it('slot counts per layout', () => {
    expect(slotCountFor('4up')).toBe(4);
    expect(slotCountFor('6up')).toBe(6);
  });
});

describe('describeCameraError', () => {
  const ok = { hasMediaDevices: true, isSecureContext: true };
  it('explains an insecure page and a missing camera API, both pointing to Upload', () => {
    expect(describeCameraError(null, { hasMediaDevices: true, isSecureContext: false })).toMatch(/secure/i);
    expect(describeCameraError(null, { hasMediaDevices: false, isSecureContext: true })).toMatch(/Upload/);
  });
  it.each([
    ['NotAllowedError', /permission/i],
    ['NotFoundError', /No camera/i],
    ['NotReadableError', /busy/i],
    ['SomethingElse', /Retry Camera/],
  ])('maps %s', (name, re) => {
    expect(describeCameraError({ name }, ok)).toMatch(re);
  });
  it('flags permission/no-device errors as not worth a looser retry', () => {
    expect(isCameraPermissionError({ name: 'NotAllowedError' })).toBe(true);
    expect(isCameraPermissionError({ name: 'NotReadableError' })).toBe(false);
    expect(isCameraPermissionError(undefined)).toBe(false);
  });
});

describe('pairFrontsAndBacks (never reorders photos)', () => {
  it('pairs by slot and keeps front order', () => {
    const p = pairFrontsAndBacks(slots(0, 1, 2, 3), slots(0, 1, 2, 3), '4up', false);
    expect(p.map((x) => [x.front.slot, x.back?.slot])).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]]);
  });
  it('a slot missing from the back shot does not shift the others', () => {
    const p = pairFrontsAndBacks(slots(0, 1, 2, 3), slots(0, 2, 3), '4up', false);
    expect(p.map((x) => x.back?.slot ?? null)).toEqual([0, null, 2, 3]);
  });
  it('a front slot that failed to slice leaves the rest on the right backs', () => {
    const p = pairFrontsAndBacks(slots(0, 2, 3), slots(0, 1, 2, 3), '4up', false);
    expect(p.map((x) => [x.front.slot, x.back?.slot])).toEqual([[0, 0], [2, 2], [3, 3]]);
  });
  it('no backs means null backs', () => {
    expect(pairFrontsAndBacks(slots(0, 1), null, '4up', false).every((x) => x.back === null)).toBe(true);
  });
  it('mirror flips each row left to right (2x2 and 3x2)', () => {
    expect(mirroredSlotMap('4up')).toEqual([1, 0, 3, 2]);
    expect(mirroredSlotMap('6up')).toEqual([2, 1, 0, 5, 4, 3]);
    const p = pairFrontsAndBacks(slots(0, 1, 2, 3), slots(0, 1, 2, 3), '4up', true);
    expect(p.map((x) => x.back?.slot)).toEqual([1, 0, 3, 2]);
  });
  it('sorts fronts into slot order', () => {
    expect(pairFrontsAndBacks(slots(3, 1, 0), null, '4up', false).map((x) => x.slot)).toEqual([0, 1, 3]);
  });
});

describe('package + price', () => {
  it('moves the price only when it still sits on the other default', () => {
    expect(priceAfterPackageChange('silver', '5')).toBe('10');
    expect(priceAfterPackageChange('bronze', '10')).toBe('5');
    expect(priceAfterPackageChange('silver', '7.5')).toBe('7.5');
    expect(priceAfterPackageChange('bronze', '5')).toBe('5');
  });
  it.each([
    ['5', 5],
    ['$7.50', 7.5],
    [' 12.345 ', 12.35],
  ])('parses %s', (raw, price) => {
    expect(parseBatchPrice(raw)).toEqual({ ok: true, price });
  });
  it.each(['', '0', '-3', 'abc', '1e9', 'NaN', 'Infinity'])('rejects %j', (raw) => {
    expect(parseBatchPrice(raw).ok).toBe(false);
  });
  it('builds the createCardDraft defaults', () => {
    expect(buildBatchDefaults('silver', 10)).toEqual({ price: 10, multiCardTier: 'silver' });
  });
});

describe('checkReadyForReview', () => {
  const base = { hasFronts: true, includedCount: 4, priceRaw: '5', signedIn: true };
  it('passes with photos, included cards, a price and a signed-in user', () => {
    expect(checkReadyForReview(base)).toEqual({ ok: true, price: 5 });
  });
  it.each([
    [{ hasFronts: false }, 'no-photos'],
    [{ includedCount: 0 }, 'none-included'],
    [{ priceRaw: '0' }, 'bad-price'],
    [{ signedIn: false }, 'signed-out'],
  ])('blocks %j', (patch, reason) => {
    const r = checkReadyForReview({ ...base, ...patch });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe(reason);
      expect(r.message.length).toBeGreaterThan(0);
    }
  });
});

describe('save results', () => {
  it('collects ids in slot order and reports failures with the first error', () => {
    const s = summarizeSaveOutcomes([
      { slot: 2, draftId: 'c' },
      { slot: 0, draftId: 'a' },
      { slot: 1, error: 'Unauthorized' },
    ]);
    expect(s).toEqual({ savedIds: ['a', 'c'], failedSlots: [1], firstError: 'Unauthorized', allSaved: false });
  });
  it('allSaved only when every outcome has an id', () => {
    expect(summarizeSaveOutcomes([{ slot: 0, draftId: 'a' }]).allSaved).toBe(true);
    expect(summarizeSaveOutcomes([]).allSaved).toBe(false);
    expect(summarizeSaveOutcomes([{ slot: 0 }]).firstError).toBe('Save failed.');
  });
  it('a retry only saves included slots that are not already saved', () => {
    expect(slotsToSave([0, 1, 2, 3], [true, true, false, true], { 0: 'a' })).toEqual([1, 3]);
  });
});
