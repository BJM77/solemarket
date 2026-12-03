import { describe, expect, it } from 'vitest';
import { scoreQuality } from './image-processing';

describe('scoreQuality', () => {
  it('a decent, in-focus card (Ben\'s screenshot: focus 42, brightness 110, contrast 61, sharpness 35) scores high, not 26%', () => {
    expect(scoreQuality({ blurScore: 42, brightnessScore: 110, contrastScore: 61, sharpnessScore: 35, glarePercentage: 1 })).toBeGreaterThanOrEqual(90);
  });
  it('blurry photos score low', () => {
    expect(scoreQuality({ blurScore: 6, brightnessScore: 120, contrastScore: 40, sharpnessScore: 4, glarePercentage: 0 })).toBeLessThan(60);
  });
  it('heavy glare and darkness pull the score down', () => {
    const good = scoreQuality({ blurScore: 30, brightnessScore: 130, contrastScore: 55, sharpnessScore: 30, glarePercentage: 0 });
    expect(scoreQuality({ blurScore: 30, brightnessScore: 130, contrastScore: 55, sharpnessScore: 30, glarePercentage: 25 })).toBeLessThan(good - 20);
    expect(scoreQuality({ blurScore: 30, brightnessScore: 35, contrastScore: 55, sharpnessScore: 30, glarePercentage: 0 })).toBeLessThan(good - 10);
  });
  it('stays in 0-100 for junk input', () => {
    expect(scoreQuality({ blurScore: NaN, brightnessScore: -5, contrastScore: 1e9, sharpnessScore: -1, glarePercentage: 500 })).toBeGreaterThanOrEqual(0);
    expect(scoreQuality({ blurScore: 1e9, brightnessScore: 150, contrastScore: 1e9, sharpnessScore: 1e9, glarePercentage: 0 })).toBe(100);
  });
});
