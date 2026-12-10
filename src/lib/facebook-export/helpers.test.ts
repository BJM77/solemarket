import { describe, expect, it } from 'vitest';
import {
  FB_TITLE_MAX,
  buildCopyAll,
  buildFacebookDescription,
  buildFacebookTitle,
  buildZip,
  crc32,
  exportFileName,
  facebookShareUrl,
  fitWithin,
  formatFacebookPrice,
  isAllowedStorageImageUrl,
  layoutFits,
  listingAbsoluteUrl,
  truncateTitle,
  watermarkLayout,
} from './helpers';

const card = {
  id: 'abc123',
  title: 'Victor Wembanyama Rookie Card #136',
  category: 'Collector Cards',
  price: 120,
  condition: 'Near Mint',
  year: 2023,
  manufacturer: 'Panini Prizm',
  player: 'Victor Wembanyama',
  cardNumber: '136',
  description: 'Clean corners.\n\n\n\nSharp edges.',
};

describe('truncateTitle', () => {
  it('leaves short titles alone and collapses spaces', () => {
    expect(truncateTitle('  Nike   Dunk Low ')).toBe('Nike Dunk Low');
  });
  it('cuts at a word boundary within the limit', () => {
    const t = truncateTitle('word '.repeat(40), 100);
    expect(t.length).toBeLessThanOrEqual(100);
    expect(t.endsWith('word')).toBe(true);
  });
  it('hard cuts a single long word and drops trailing separators', () => {
    expect(truncateTitle('a'.repeat(150), 100)).toHaveLength(100);
    expect(truncateTitle('Alpha Beta Gamma - Delta Epsilon', 22)).toBe('Alpha Beta Gamma');
  });
});

describe('buildFacebookTitle', () => {
  it('adds year and maker for cards when missing, within 100 chars', () => {
    expect(buildFacebookTitle(card)).toBe('2023 Panini Prizm Victor Wembanyama Rookie Card #136');
    expect(buildFacebookTitle({ ...card, title: 'x '.repeat(80) }).length).toBeLessThanOrEqual(FB_TITLE_MAX);
  });
  it('does not repeat facts already in the title', () => {
    expect(buildFacebookTitle({ ...card, title: '2023 Panini Prizm Wemby' })).toBe('2023 Panini Prizm Wemby');
  });
  it('adds brand and size for sneakers', () => {
    expect(buildFacebookTitle({ id: 'x', title: 'Dunk Low Panda', category: 'Sneakers', brand: 'Nike', size: '10' })).toBe('Nike Dunk Low Panda Size US 10');
  });
});

describe('price and description', () => {
  it('formats prices for display and for the price box', () => {
    expect(formatFacebookPrice(120)).toEqual({ display: '$120', copy: '120' });
    expect(formatFacebookPrice('45.5')).toEqual({ display: '$45.50', copy: '45.50' });
    expect(formatFacebookPrice(0)).toBeNull();
    expect(formatFacebookPrice(undefined)).toBeNull();
  });
  it('builds the description from real fields and ends with the absolute URL', () => {
    const d = buildFacebookDescription(card);
    expect(d).toContain('Price: $120');
    expect(d).toContain('Condition: Near Mint');
    expect(d).toContain('Player: Victor Wembanyama');
    expect(d).toContain('Clean corners.\n\nSharp edges.');
    expect(d).toContain('Payment: PayID or cash.');
    expect(d.endsWith(listingAbsoluteUrl(card))).toBe(true);
    expect(listingAbsoluteUrl(card)).toBe('https://benched.au/cards/victor-wembanyama-rookie-card-136/abc123');
  });
  it('never makes up claims', () => {
    const d = buildFacebookDescription(card).toLowerCase();
    for (const word of ['authentic', 'guarantee', 'protection', 'verified']) expect(d).not.toContain(word);
  });
  it('skips fields the listing does not have, and raw grading', () => {
    const d = buildFacebookDescription({ id: 'z', title: 'Thing', price: 10, gradingCompany: 'Raw' });
    expect(d).not.toContain('Condition');
    expect(d).not.toContain('Grade');
    const graded = buildFacebookDescription({ ...card, gradingCompany: 'PSA', grade: '10' });
    expect(graded).toContain('Grade: PSA 10');
  });
  it('keeps very long descriptions under the Facebook limit and still ends with the URL', () => {
    const d = buildFacebookDescription({ ...card, description: 'word '.repeat(2000) });
    expect(d.length).toBeLessThanOrEqual(5000);
    expect(d.endsWith(listingAbsoluteUrl(card))).toBe(true);
  });
  it('builds copy-all and the sharer URL', () => {
    expect(buildCopyAll('T', '120', 'D')).toBe('T\n\nPrice: $120\n\nD');
    expect(buildCopyAll('T', null, 'D')).toBe('T\n\nD');
    expect(facebookShareUrl('https://benched.au/a?b=1')).toBe('https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fbenched.au%2Fa%3Fb%3D1');
  });
});

describe('watermark geometry', () => {
  it('puts the logo in the top-right at about 14% of the width with padding', () => {
    const l = watermarkLayout(1000, 800, 490, 200);
    expect(l.logo.w).toBe(140);
    expect(l.logo.h).toBe(57);
    expect(l.backing.y).toBe(25);
    expect(l.backing.x + l.backing.w).toBe(1000 - 25);
    expect(l.logo.x).toBeGreaterThan(l.backing.x);
    expect(l.logo.y).toBeGreaterThan(l.backing.y);
    expect(layoutFits(1000, 800, l)).toBe(true);
  });
  it('stays readable on small images and inside tall or narrow ones', () => {
    const small = watermarkLayout(300, 300, 490, 200);
    expect(small.logo.w).toBe(72); // 72px floor
    expect(watermarkLayout(120, 120, 490, 200).logo.w).toBe(36); // never above 30% of the width
    expect(layoutFits(300, 300, small)).toBe(true);
    const wide = watermarkLayout(2400, 1200, 490, 200);
    expect(wide.logo.w).toBe(336);
    expect(layoutFits(2400, 1200, wide)).toBe(true);
  });
  it('fits photos within the max edge without upscaling', () => {
    expect(fitWithin(4000, 3000, 2400)).toEqual({ width: 2400, height: 1800 });
    expect(fitWithin(800, 600, 2400)).toEqual({ width: 800, height: 600 });
  });
});

describe('file names', () => {
  it('numbers photos in order', () => {
    expect(exportFileName('Wemby Rookie #136!', 0, 5)).toBe('benched-wemby-rookie-136-01.jpg');
    expect(exportFileName('', 11, 12)).toBe('benched-listing-12.jpg');
  });
});

describe('isAllowedStorageImageUrl', () => {
  const bucket = 'studio-3973035687-658c0.firebasestorage.app';
  it('accepts only this project bucket over https', () => {
    expect(isAllowedStorageImageUrl('https://firebasestorage.googleapis.com/v0/b/' + bucket + '/o/products%2Fa.jpg?alt=media')).toBe(true);
    expect(isAllowedStorageImageUrl('https://storage.googleapis.com/' + bucket + '/products/a.jpg')).toBe(true);
  });
  it('rejects other buckets, hosts, schemes and tricks', () => {
    expect(isAllowedStorageImageUrl('https://firebasestorage.googleapis.com/v0/b/other-bucket/o/a.jpg')).toBe(false);
    expect(isAllowedStorageImageUrl('http://firebasestorage.googleapis.com/v0/b/' + bucket + '/o/a.jpg')).toBe(false);
    expect(isAllowedStorageImageUrl('https://evil.com/v0/b/' + bucket + '/o/a.jpg')).toBe(false);
    expect(isAllowedStorageImageUrl('https://firebasestorage.googleapis.com.evil.com/v0/b/' + bucket + '/o/a.jpg')).toBe(false);
    expect(isAllowedStorageImageUrl('https://user@firebasestorage.googleapis.com/v0/b/' + bucket + '/o/a.jpg')).toBe(false);
    expect(isAllowedStorageImageUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedStorageImageUrl('not a url')).toBe(false);
    expect(isAllowedStorageImageUrl('')).toBe(false);
  });
});

describe('buildZip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('writes a valid store-only archive in order', () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([9, 8, 7, 6]);
    const zip = buildZip([{ name: 'one.jpg', data: a }, { name: 'two.jpg', data: b }], new Date(2026, 11, 10, 12, 0, 0));
    const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    const cenOffset = v.getUint32(end + 16, true);
    expect(v.getUint32(cenOffset, true)).toBe(0x02014b50);
    expect(v.getUint32(cenOffset + 16, true)).toBe(crc32(a));
    // first local entry: header 30 + name 7, then the data
    expect(Array.from(zip.slice(37, 40))).toEqual([1, 2, 3]);
    expect(new TextDecoder().decode(zip.slice(30, 37))).toBe('one.jpg');
  });
});
