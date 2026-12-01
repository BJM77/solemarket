import { test, expect } from '@playwright/test';

/**
 * Replaces getUserMedia with a canvas stream: a textured portrait card (63x88) on a
 * plain white background, so the real detector + gate + warp run end to end.
 */
const fakeCamera = (mode: 'card' | 'empty') => `
  (() => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480;
    const ctx = c.getContext('2d');
    const draw = () => {
      ctx.fillStyle = '#ececec'; ctx.fillRect(0, 0, 640, 480); // off-white: pure #fff reads as clipped glare
      if (${JSON.stringify(mode)} === 'card') {
        const h = 330, w = Math.round(h * 63 / 88), x = (640 - w) / 2, y = 75;
                // Once the front is captured, show a different "back" so the flip check passes.
        const back = !!document.querySelector('[data-testid="autocard-front"]');
        ctx.fillStyle = back ? '#7f1d1d' : '#1e3a8a'; ctx.fillRect(x, y, w, h);
        for (let i = 0; i < 12; i++) {
          ctx.fillStyle = i % 2 ? (back ? '#22c55e' : '#f59e0b') : '#0f172a';
          if (back) ctx.fillRect(x + 10 + i * 15, y + 10, 8, h - 20); else ctx.fillRect(x + 10, y + 10 + i * 25, w - 20, 10);
        }
      }
      requestAnimationFrame(draw);
    };
    draw();
    const stream = c.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  })();
`;

/** /sell/autofast is a signed-in seller page; set E2E_SESSION_COOKIE (a Firebase session cookie) to run the capture tests. */
const session = process.env.E2E_SESSION_COOKIE;
const signIn = async (page: import('@playwright/test').Page, baseURL?: string) => {
  await page.context().addCookies([{ name: '__session', value: session!, url: baseURL || 'http://localhost:9007' }]);
};

test('/autocard redirects to Autofast, which requires sign-in', async ({ page }) => {
  await page.goto('/autocard');
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fsell%2Fautofast/, { timeout: 15000 });
});

test.describe('Autofast capture', () => {
  test.skip(!session, 'needs E2E_SESSION_COOKIE');

  test('auto-captures front then back and hands the card off', async ({ page, baseURL }) => {
    await signIn(page, baseURL);
    await page.addInitScript(fakeCamera('card'));
    await page.goto('/sell/autofast');
    await expect(page.getByRole('heading', { name: 'Autofast' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('autocard-outline')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('autocard-front')).toBeVisible({ timeout: 15000 });
    const size = await page.getByTestId('autocard-front').evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
    // Card (63:88) plus a 3 mm border on every side: 69:94 overall, at the card's native size.
    expect(size[0] / size[1]).toBeCloseTo(69 / 94, 2);
    // Rapid mode saves the pair in the background and resets for the next card.
    await expect(page.getByText('Card saved ✓').first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('autofast-status')).toBeVisible();
  });

  test('shows guidance and manual shutter when no card is present', async ({ page, baseURL }) => {
    await signIn(page, baseURL);
    await page.addInitScript(fakeCamera('empty'));
    await page.goto('/sell/autofast');
    await expect(page.getByTestId('autocard-guidance').filter({ hasText: /Place (a )?card|background/i }).first()).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Take photo manually/ }).click();
    await expect(page.getByTestId('autocard-front')).toBeVisible();
  });
});
