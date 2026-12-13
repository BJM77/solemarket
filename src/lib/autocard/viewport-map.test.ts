import { describe, it, expect } from 'vitest';
import { coverMap, videoToView, viewRectToVideo, viewToVideo, visibleVideoRect } from './viewport-map';

describe('object-cover viewport <-> raw video frame mapping', () => {
  it('identity when the box has the video aspect', () => {
    const m = coverMap(320, 427, 3840 * (320 / 3840), 427);
    expect(m.scale).toBeCloseTo(1, 6); expect(m.offsetX).toBeCloseTo(0, 6); expect(m.offsetY).toBeCloseTo(0, 6);
  });
  it('Samsung S22 Ultra portrait: 2160x3840 stream in a tall 360x720 box crops left/right', () => {
    const m = coverMap(360, 720, 2160, 3840);
    expect(m.scale).toBeCloseTo(720 / 3840, 10); // height fills the box
    const vis = visibleVideoRect(m);
    expect(vis.y0).toBeCloseTo(0, 6); expect(vis.y1).toBeCloseTo(3840, 6);
    const visW = 360 / m.scale;
    expect(vis.x1 - vis.x0).toBeCloseTo(visW, 6);
    expect(vis.x0).toBeCloseTo((2160 - visW) / 2, 6); // equal crop each side
    // centre maps to centre, round trip is exact
    expect(viewToVideo(m, { x: 180, y: 360 })).toEqual({ x: 1080, y: 1920 });
    const p = { x: 37, y: 501 };
    // and a 360x560 box (wider than the stream) crops top/bottom instead
    const m2 = coverMap(360, 560, 2160, 3840);
    expect(m2.scale).toBeCloseTo(360 / 2160, 10);
    expect(visibleVideoRect(m2).x0).toBeCloseTo(0, 6);
    expect(visibleVideoRect(m2).y0).toBeGreaterThan(0);
    const back = videoToView(m, viewToVideo(m, p));
    expect(back.x).toBeCloseTo(p.x, 9); expect(back.y).toBeCloseTo(p.y, 9);
  });
  it('landscape stream in a portrait box crops a lot from the sides', () => {
    const m = coverMap(300, 420, 1920, 1080);
    const vis = visibleVideoRect(m);
    expect(vis.y1 - vis.y0).toBeCloseTo(1080, 6);
    expect(vis.x1 - vis.x0).toBeCloseTo((300 / 420) * 1080, 6);
  });
  it('portrait stream in a wide box crops top/bottom (guide rect maps inside the frame)', () => {
    const m = coverMap(600, 400, 1080, 1920);
    const vis = visibleVideoRect(m);
    expect(vis.x0).toBeCloseTo(0, 6); expect(vis.x1).toBeCloseTo(1080, 6);
    expect(vis.y0).toBeGreaterThan(0);
    const g = viewRectToVideo(m, { x0: 200, y0: 50, x1: 400, y1: 350 });
    expect(g.x0).toBeCloseTo(360, 6); expect(g.x1).toBeCloseTo(720, 6);
    expect(g.y0).toBeGreaterThanOrEqual(vis.y0); expect(g.y1).toBeLessThanOrEqual(vis.y1);
  });
});
