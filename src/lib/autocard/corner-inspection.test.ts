import { describe, it, expect } from 'vitest';
import {
  createInitialCornerState,
  getCornerCropRects,
  summarizeCornerInspection,
} from './corner-inspection';

describe('getCornerCropRects', () => {
  it('places square crops flush to all four corners', () => {
    const rects = getCornerCropRects(1000, 1400, 0.25);
    expect(rects.topLeft).toEqual({ x: 0, y: 0, width: 250, height: 250 });
    expect(rects.topRight).toEqual({ x: 750, y: 0, width: 250, height: 250 });
    expect(rects.bottomLeft).toEqual({ x: 0, y: 1150, width: 250, height: 250 });
    expect(rects.bottomRight).toEqual({ x: 750, y: 1150, width: 250, height: 250 });
  });
});

describe('summarizeCornerInspection', () => {
  it('reports 0/4 inspected initially', () => {
    const summary = summarizeCornerInspection(createInitialCornerState());
    expect(summary.inspectedCount).toBe(0);
    expect(summary.summaryLine).toBe('0/4 corners inspected');
    expect(summary.listingNote).toBe('');
  });

  it('reports all clean when all 4 corners are marked clean', () => {
    const state = createInitialCornerState();
    state.topLeft.status = 'clean';
    state.topRight.status = 'clean';
    state.bottomLeft.status = 'clean';
    state.bottomRight.status = 'clean';

    const summary = summarizeCornerInspection(state);
    expect(summary.inspectedCount).toBe(4);
    expect(summary.cleanCount).toBe(4);
    expect(summary.issueCount).toBe(0);
    expect(summary.summaryLine).toBe('4/4 corners inspected · All clean');
    expect(summary.listingNote).toContain('All 4 corners checked clean');
  });

  it('lists specific user-ticked issues per corner', () => {
    const state = createInitialCornerState();
    state.topLeft.status = 'clean';
    state.topRight = { status: 'issue', issues: ['whitening', 'rounding'] };
    state.bottomLeft.status = 'clean';
    state.bottomRight = { status: 'issue', issues: ['ding'] };

    const summary = summarizeCornerInspection(state);
    expect(summary.inspectedCount).toBe(4);
    expect(summary.cleanCount).toBe(2);
    expect(summary.issueCount).toBe(2);
    expect(summary.summaryLine).toContain('TR: whitening, rounding');
    expect(summary.summaryLine).toContain('BR: ding / crease');
  });
});
