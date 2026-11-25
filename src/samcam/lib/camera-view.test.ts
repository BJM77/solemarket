import { describe, expect, it, vi } from 'vitest';
import { coverRectToVideo, isFullScreenScanner, openRearCamera, rearCameraLadder } from './camera-view';

describe('openRearCamera', () => {
  const stream = {} as MediaStream;
  const primary = { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } } as MediaTrackConstraints;
  it('uses the profile constraints first', async () => {
    const gum = vi.fn().mockResolvedValue(stream);
    await expect(openRearCamera(primary, gum)).resolves.toBe(stream);
    expect(gum).toHaveBeenCalledWith({ video: primary, audio: false });
  });
  it('keeps asking for the rear camera before falling back to any camera', async () => {
    const over = Object.assign(new Error('over'), { name: 'OverconstrainedError' });
    const gum = vi.fn().mockRejectedValueOnce(over).mockResolvedValue(stream);
    await openRearCamera(primary, gum);
    expect((gum.mock.calls[1][0] as any).video.facingMode).toEqual({ ideal: 'environment' });
    const ladder = rearCameraLadder(primary);
    ladder.slice(0, -1).forEach((c) => expect(JSON.stringify(c.video)).toContain('environment'));
    expect(ladder.at(-1)).toEqual({ video: true, audio: false });
  });
  it('stops on a permission error and keeps its message', async () => {
    const gum = vi.fn().mockRejectedValue(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
    await expect(openRearCamera(primary, gum)).rejects.toThrow('Permission denied');
    expect(gum).toHaveBeenCalledTimes(1);
  });
});

describe('coverRectToVideo', () => {
  it('maps a centred frame on a portrait 4:3 stream shown object-cover in a tall box', () => {
    // 1920x2560 video in a 412x600 box: scale = max(412/1920, 600/2560) = 0.2346; width overflows.
    const r = coverRectToVideo(1920, 2560, 412, 600, { x: 63, y: 55, w: 286, h: 400 }, 2.5 / 3.5)!;
    const scale = Math.max(412 / 1920, 600 / 2560);
    expect(r.sh).toBeCloseTo(400 / scale, -1);
    expect(r.sw / r.sh).toBeCloseTo(2.5 / 3.5, 2);
    expect(r.sx + r.sw / 2).toBeCloseTo(960, -1);
    expect(r.sy + r.sh / 2).toBeCloseTo(255 / scale, -1);
  });
  it('maps a landscape 16:9 stream cropped left/right in a portrait box', () => {
    const r = coverRectToVideo(3840, 2160, 412, 700, { x: 106, y: 150, w: 200, h: 280 })!;
    const scale = 700 / 2160, offX = (412 - 3840 * scale) / 2;
    expect(r.sx).toBe(Math.round((106 - offX) / scale));
    expect(r.sw).toBe(Math.round(200 / scale));
  });
  it('clamps inside the video and keeps the aspect', () => {
    const r = coverRectToVideo(640, 480, 640, 480, { x: -50, y: -50, w: 400, h: 560 }, 2.5 / 3.5)!;
    expect(r.sx).toBeGreaterThanOrEqual(0); expect(r.sy).toBeGreaterThanOrEqual(0);
    expect(r.sx + r.sw).toBeLessThanOrEqual(640); expect(r.sy + r.sh).toBeLessThanOrEqual(480);
    expect(r.sw / r.sh).toBeCloseTo(2.5 / 3.5, 2);
  });
  it('returns null for unknown sizes', () => {
    expect(coverRectToVideo(0, 0, 100, 100, { x: 0, y: 0, w: 10, h: 10 })).toBeNull();
  });
});

describe('isFullScreenScanner', () => {
  it('only SamCam capture hides the site chrome', () => {
    expect(isFullScreenScanner(['samcam', 'capture'])).toBe(true);
    expect(isFullScreenScanner(['samcam'])).toBe(false);
    expect(isFullScreenScanner(['sell', 'autofast'])).toBe(false);
    expect(isFullScreenScanner([])).toBe(false);
  });
});
