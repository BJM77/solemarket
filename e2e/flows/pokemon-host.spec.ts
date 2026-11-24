import { test, expect } from '@playwright/test';
import { flowsEnabled } from './helpers';

// pokemon.benched.au serves the Pokémon storefront (middleware host routing). Locally the
// same host routing answers on pokemon.localhost, which browsers resolve to this machine.
const mainBase = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:9007';
const pokemonBase = mainBase.replace('://localhost', '://pokemon.localhost');
// API requests go to the main base with the Pokémon host in x-forwarded-host (as App Hosting
// sends it), so they don't depend on the OS resolving *.localhost.
const pokemonHostHeader = { 'x-forwarded-host': new URL(pokemonBase).host };

test.describe('Pokémon host (seeded emulators)', () => {
  test.skip(!flowsEnabled || !pokemonBase.includes('pokemon.localhost'), 'needs E2E_EMULATORS=true and a localhost base URL');

  test('homepage is the Pokémon storefront with its own header, never the basketball site', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(`${pokemonBase}/`);
    await expect(page.locator('[data-storefront-header="pokemon"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-storefront-footer="pokemon"]')).toBeAttached();
    await expect(page.getByRole('heading', { name: /Pokémon cards and TCG singles/i })).toBeVisible();
    // The basketball header and footer are not rendered here.
    await expect(page.locator('footer:not([data-storefront-footer])')).toHaveCount(0);
    // Sports cards (the seeded Bronze/Gold basketball cards) never show here.
    await expect(page.locator('#main-content a[href*="/e2e-bronze-"]')).toHaveCount(0);
    expect(new URL(page.url()).host).toContain('pokemon.localhost');
  });

  test('a Pokémon listing opens inside the Pokémon storefront', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(`${pokemonBase}/product/e2e-live-1`);
    await expect(page.getByRole('heading', { name: /E2E Charizard Test Card/i }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-storefront-header="pokemon"]')).toBeVisible();
    expect(new URL(page.url()).host).toContain('pokemon.localhost');
  });

  test('basketball pages and listings go back to the main site', async ({ page }) => {
    test.setTimeout(90_000);
    const res = await page.request.get(`${mainBase}/shoes`, { maxRedirects: 0, headers: pokemonHostHeader });
    expect(res.status()).toBe(308);
    expect(res.headers()['location']).toMatch(/\/shoes$/);
    expect(res.headers()['location']).not.toContain('pokemon.');

    // A basketball card listing requested on the Pokémon host goes to its page on benched.au.
    const card = await page.request.get(`${mainBase}/cards/e2e-bronze-card-1/e2e-bronze-1`, { maxRedirects: 0, headers: pokemonHostHeader });
    expect([307, 308]).toContain(card.status());
    expect(card.headers()['location']).toMatch(/\/cards\/[^/]+\/e2e-bronze-1$/);
    expect(card.headers()['location']).not.toContain('pokemon.');
  });
});
