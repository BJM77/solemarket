import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { evaluateExifFields } from './exif-verify';

describe('evaluateExifFields', () => {
  const now = new Date('2026-12-20T12:00:00Z').getTime();

  it('returns true for a recent Perth WA photo from real camera hardware', () => {
    const res = evaluateExifFields(
      {
        latitude: -31.9505,
        longitude: 115.8605,
        DateTimeOriginal: new Date(now - 2 * 24 * 60 * 60 * 1000),
        Make: 'Apple',
        Model: 'iPhone 16 Pro',
      },
      now
    );
    expect(res).toEqual({ exifVerified: true });
    // Never leak raw coordinates in return object
    expect('latitude' in res).toBe(false);
    expect('longitude' in res).toBe(false);
  });

  it('returns false for GPS outside Australia', () => {
    const res = evaluateExifFields(
      {
        latitude: 34.0522,
        longitude: -118.2437,
        DateTimeOriginal: new Date(now - 1000 * 60 * 60),
        Make: 'Google',
        Model: 'Pixel 9',
      },
      now
    );
    expect(res).toEqual({ exifVerified: false });
  });

  it('returns false for photos older than 7 days', () => {
    const res = evaluateExifFields(
      {
        latitude: -33.8688,
        longitude: 151.2093,
        DateTimeOriginal: new Date(now - 8 * 24 * 60 * 60 * 1000),
        Make: 'Samsung',
      },
      now
    );
    expect(res).toEqual({ exifVerified: false });
  });

  it('returns false when Make and Model are both missing (screenshots / AI images)', () => {
    const res = evaluateExifFields(
      {
        latitude: -37.8136,
        longitude: 144.9631,
        DateTimeOriginal: new Date(now - 1000 * 60 * 30),
      },
      now
    );
    expect(res).toEqual({ exifVerified: false });
  });

  it('returns false when metadata is null/missing', () => {
    expect(evaluateExifFields(null, now)).toEqual({ exifVerified: false });
    expect(evaluateExifFields(undefined, now)).toEqual({ exifVerified: false });
  });
});
