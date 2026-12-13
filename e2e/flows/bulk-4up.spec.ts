import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn } from './helpers';

/**
 * 4-Up Bulk: the camera opens by itself, a small Upload button sits beside the shutter, a capture
 * slices the sheet and moves on to the backs, and Package & price + Review & Live are on the page.
 * Uses a fake camera (canvas stream) so no hardware is needed. Nothing is saved or published.
 */
const fakeCamera = `
  (() => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 960;
    const ctx = c.getContext('2d');
    const draw = () => {
      ctx.fillStyle = '#e5e7eb'; ctx.fillRect(0, 0, 1280, 960);
      for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) {
        ctx.fillStyle = (r + k) % 2 ? '#1e3a8a' : '#7f1d1d';
        ctx.fillRect(110 + k * 370, 70 + r * 440, 300, 420);
      }
      requestAnimationFrame(draw);
    };
    draw();
    const stream = c.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  })();
`;

test.describe('4-Up Bulk', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('camera opens on load, Upload is available, capture moves on to backs, package & price and Review & Live are there', async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => { if (!/Installations|API key not valid/i.test(e.message)) errors.push(e.message); });
    await page.addInitScript(fakeCamera);
    await signIn(page, 'seller@e2e.test', '/sell/bulk-4up');
    await page.goto('/sell/bulk-4up');

    // Camera is already running: no tap needed.
    const video = page.getByTestId('bulk-camera-video');
    await expect(video).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !!v.srcObject && v.videoWidth > 0), { timeout: 15_000 }).toBe(true);
    await expect(page.getByTestId('bulk-upload-btn')).toBeVisible();

    // Package, price and the Review & Live button are on the page; nothing to review before a capture.
    await expect(page.getByTestId('bulk-package-price')).toBeVisible();
    await expect(page.getByTestId('bulk-review-live-btn')).toBeDisabled();

    // Capture the fronts: previews appear and the camera reopens for the backs.
    await page.getByTestId('bulk-capture-btn').click();
    await expect(page.getByAltText(/^Front 1$/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Skip backs' })).toBeVisible();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !!v.srcObject && v.videoWidth > 0), { timeout: 15_000 }).toBe(true);

    // Skip the backs: camera closes, Review & Live becomes available.
    await page.getByRole('button', { name: 'Skip backs' }).click();
    await expect(page.getByTestId('bulk-camera-panel')).toHaveCount(0);
    await expect(page.getByTestId('bulk-review-live-btn')).toBeEnabled();
    expect(errors).toEqual([]);
  });
});
