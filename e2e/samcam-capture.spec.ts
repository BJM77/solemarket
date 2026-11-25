import { test, expect } from '@playwright/test';

/**
 * SamCam capture on an Android-sized screen with a fake colour camera (portrait 4:3, like the
 * 2560x1920 stream it asks for). The preview must be in colour, fit the screen with the
 * shutter visible (no scrolling), and render without the site header / footer.
 */
const fakeCamera = `
  (() => {
    const c = document.createElement('canvas'); c.width = 960; c.height = 1280;
    const ctx = c.getContext('2d');
    const draw = () => {
      ctx.fillStyle = '#16a34a'; ctx.fillRect(0, 0, 960, 1280);
      ctx.fillStyle = '#dc2626'; ctx.fillRect(250, 300, 460, 644);
      requestAnimationFrame(draw);
    };
    draw();
    const stream = c.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  })();
`;

test.describe('SamCam capture viewport', () => {
  test.use({ viewport: { width: 412, height: 915 }, bypassCSP: true, isMobile: true, hasTouch: true });

  test('colour preview fits the screen, shutter visible, no site chrome', async ({ page }) => {
    await page.addInitScript(fakeCamera);
    await page.goto('/samcam/capture');
    const video = page.getByTestId('samcam-video');
    await expect(video).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);

    // Colour: no CSS filter or dimming on the preview.
    const style = await video.evaluate((v) => { const s = getComputedStyle(v); return { filter: s.filter, opacity: s.opacity, blend: s.mixBlendMode }; });
    expect(style.filter).toBe('none');
    expect(Number(style.opacity)).toBe(1);
    expect(style.blend).toBe('normal');

    // Fits the viewport: nothing scrolls, the preview and shutter are fully on screen.
    const fit = await page.evaluate(() => ({ sh: document.scrollingElement!.scrollHeight, sw: document.scrollingElement!.scrollWidth, ih: innerHeight, iw: innerWidth }));
    expect(fit.sh).toBeLessThanOrEqual(fit.ih + 1);
    expect(fit.sw).toBeLessThanOrEqual(fit.iw + 1);
    const vb = (await video.boundingBox())!;
    expect(vb.y).toBeGreaterThanOrEqual(0);
    expect(vb.y + vb.height).toBeLessThanOrEqual(915 + 1);
    const shutter = page.getByTestId('samcam-shutter');
    await expect(shutter).toBeInViewport({ ratio: 1 });

    // The card frame sits inside the preview and is card-shaped (2.5:3.5).
    const fb = (await page.getByTestId('samcam-frame').boundingBox())!;
    expect(fb.x).toBeGreaterThanOrEqual(vb.x - 1);
    expect(fb.x + fb.width).toBeLessThanOrEqual(vb.x + vb.width + 1);
    expect(fb.y).toBeGreaterThanOrEqual(vb.y - 1);
    expect(fb.y + fb.height).toBeLessThanOrEqual(vb.y + vb.height + 1);
    expect(fb.width / fb.height).toBeCloseTo(2.5 / 3.5, 1);

    // Full-screen scanner: the site header (search) and footer are not rendered.
    await expect(page.getByPlaceholder(/Find It Here/i)).toHaveCount(0);
    await expect(page.getByText('Find It Here')).toHaveCount(0);
    await expect(page.locator('footer')).toHaveCount(0);
  });
});
