import { describe, it, expect } from 'vitest';
import { ogProductCondition, schemaItemCondition } from './item-condition';

const NEW = 'https://schema.org/NewCondition';
const USED = 'https://schema.org/UsedCondition';

describe('schemaItemCondition', () => {
  it.each([
    ['New', NEW], ['Brand New', NEW], ['New with tags', NEW], ['New (no box)', NEW], ['Deadstock', NEW], ['Sealed', NEW],
    ['Used', USED], ['Used - Like New', USED], ['Used - Good', USED], ['Near Mint', USED], ['Mint', USED], ['Raw', USED], ['Excellent', USED],
  ])('%s -> %s', (input, expected) => expect(schemaItemCondition(input)).toBe(expected));
  it('omits unknown/empty', () => expect(schemaItemCondition('')).toBeUndefined());
  it('refurbished', () => expect(schemaItemCondition('Refurbished')).toBe('https://schema.org/RefurbishedCondition'));
});

describe('ogProductCondition', () => {
  it.each([
    ['Near Mint', 'used'], ['Mint', 'used'], ['Gem Mint 10', 'used'], ['PSA 10', 'used'], ['Used - Like New', 'used'], ['Raw', 'used'],
    ['New', 'new'], ['Brand New', 'new'], ['Deadstock', 'new'], ['BNIB', 'new'], ['Refurbished', 'refurbished'],
  ])('%s -> %s', (input, expected) => expect(ogProductCondition(input)).toBe(expected));
  it('omits unknown/empty', () => {
    expect(ogProductCondition('')).toBeUndefined();
    expect(ogProductCondition(undefined)).toBeUndefined();
  });
});
