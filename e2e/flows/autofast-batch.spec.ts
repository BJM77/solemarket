import { test, expect } from '@playwright/test';
import { flowsEnabled, signIn } from './helpers';

/**
 * Autofast batch flow with a fake camera: a canvas stream showing a textured portrait card
 * (63x88) on a plain background. The front/back faces differ so the flip check passes, and
 * the "card number" changes per card so each pair is a new card.
 */
const fakeCamera = `
  (() => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480;
    const ctx = c.getContext('2d');
    const draw = () => {
      ctx.fillStyle = '#ececec'; ctx.fillRect(0, 0, 640, 480);
      const h = 330, w = Math.round(h * 63 / 88), x = (640 - w) / 2, y = 75;
      const back = !!document.querySelector('[data-testid="autocard-front"]');
      ctx.fillStyle = back ? '#7f1d1d' : '#1e3a8a'; ctx.fillRect(x, y, w, h);
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = i % 2 ? (back ? '#22c55e' : '#f59e0b') : '#0f172a';
        if (back) ctx.fillRect(x + 10 + i * 15, y + 10, 8, h - 20); else ctx.fillRect(x + 10, y + 10 + i * 25, w - 20, 10);
      }
      requestAnimationFrame(draw);
    };
    draw();
    const stream = c.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  })();
`;

test.describe('Autofast batch capture', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled, 'needs E2E_EMULATORS=true and seeded emulators');

  test('keeps the camera live after a card is handed off, so the next card auto-captures', async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    // Ignore the emulator demo key's Firebase Installations noise; anything else is a real crash.
    page.on('pageerror', (e) => { if (!/Installations|API key not valid/i.test(e.message)) errors.push(e.message); });
    await page.addInitScript(fakeCamera);
    await signIn(page, 'seller@e2e.test', '/sell/autofast');
    await page.goto('/sell/autofast');
    await expect(page.getByRole('heading', { name: 'Autofast' })).toBeVisible({ timeout: 30_000 });

    const video = page.getByTestId('autocard-video');
    const live = () => video.evaluate((v: HTMLVideoElement) => !!v.srcObject && v.videoWidth > 0 && !v.paused);

    const status = page.getByTestId('autofast-status');
    const cards = async () => Number(await status.getAttribute('data-cards'));

    // Card 1: front then back auto-capture, then the pair is handed to the background queue.
    await expect.poll(cards, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);

    // The viewfinder must still be showing the camera (it used to go blank/white here).
    await expect(video).toBeVisible();
    await expect.poll(live, { timeout: 10_000 }).toBe(true);
    await expect(page.getByTestId('autocard-guidance')).not.toHaveText(/Camera unavailable|Camera paused/);

    // Card 2 auto-captures too, with no manual button press.
    await expect.poll(cards, { timeout: 45_000 }).toBeGreaterThanOrEqual(2);

    // Review drafts and come back: the camera restarts.
    await page.getByRole('button', { name: 'Review drafts' }).click();
    await page.getByRole('button', { name: /Back to scanning/ }).click();
    await expect.poll(live, { timeout: 15_000 }).toBe(true);
    await expect(page.getByTestId('scanner-error')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Save to: Collection saves scanned cards to My Collection instead of drafts', async ({ page }) => {
    test.setTimeout(150_000);
    const { default: admin } = await import('firebase-admin');
    const projectId = process.env.GCLOUD_PROJECT || 'demo-benched';
    if (!projectId.startsWith('demo-')) throw new Error('Refusing to touch a non-demo project');
    process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
    const app = admin.apps.find((a) => a?.name === 'e2e-autofast-col') || admin.initializeApp({ projectId }, 'e2e-autofast-col');
    const col = app.firestore().collection('users/e2e-seller/collection');
    await Promise.all((await col.get()).docs.map((d) => d.ref.delete()));

    await page.addInitScript(fakeCamera);
    await signIn(page, 'seller@e2e.test', '/sell/autofast?dest=collection');
    await page.goto('/sell/autofast?dest=collection');
    await expect(page.getByRole('heading', { name: 'Autofast' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('autofast-dest').locator('[data-dest="collection"]')).toHaveAttribute('aria-checked', 'true');

    // One card scans and saves to the collection (AI may fail on the emulator; the record still saves).
    await expect.poll(async () => (await col.where('source', '==', 'autofast').get()).size, { timeout: 90_000 }).toBeGreaterThanOrEqual(1);
    const doc = (await col.where('source', '==', 'autofast').limit(1).get()).docs[0].data();
    expect(doc.frontImageUrl).toContain('collection');
    expect(doc.backImageUrl).toBeTruthy();
    expect(doc.status).toBe('owned');
    await expect(page.getByRole('link', { name: /My Collection \(\d+\)/ })).toBeVisible({ timeout: 30_000 });
  });
});

