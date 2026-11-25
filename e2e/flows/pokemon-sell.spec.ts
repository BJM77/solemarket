import path from 'node:path';
import { test, expect, Page } from '@playwright/test';
import { flowsEnabled, PASSWORD, productByTitle, signIn } from './helpers';

// The Pokémon sell form: pokemon.benched.au/sell (served from /pokemon/sell) with the Pokémon
// header, publishing through the normal draft + publish path onto the Pokémon storefront.
const mainBase = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:9007';
const pokemonBase = mainBase.replace('://localhost', '://pokemon.localhost');

/** Sign in on the Pokémon host itself (session cookies are per host). */
async function signInOnPokemonHost(page: Page, email: string) {
  await page.goto(`${pokemonBase}/sign-in?redirect=${encodeURIComponent('/sell')}`);
  const form = page.locator('form').filter({ has: page.locator('input[type="password"]') }).first();
  await form.locator('input[type="email"]').fill(email);
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
  await expect.poll(async () => (await page.context().cookies(pokemonBase)).some((c) => c.name === 'session' || c.name === '__session'), { timeout: 30_000 }).toBe(true);
}

test.describe('Pokémon sell form (seeded emulators)', () => {
  test.use({ bypassCSP: true });
  test.skip(!flowsEnabled || !pokemonBase.includes('pokemon.localhost'), 'needs E2E_EMULATORS=true and a localhost base URL');

  test('signed-out sellers are asked to sign in', async ({ page }) => {
    const res = await page.request.get(`${mainBase}/pokemon/sell`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()['location']).toContain('/sign-in?redirect=%2Fpokemon%2Fsell');
  });

  test('old main-site Pokémon sell links open the Pokémon form', async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page, 'seller@e2e.test', '/sell/create');
    await page.goto('/sell/create?category=Collector+Cards&subCategory=Pok%C3%A9mon&storefront=pokemon');
    // The main sell form hands TCG links to /pokemon/sell.
    await expect(page).toHaveURL(/\/pokemon\/sell$/, { timeout: 60_000 });
    await expect(page.getByTestId('pokemon-listing-form')).toBeVisible({ timeout: 30_000 });
  });

  test('a seller lists a graded Pokémon card on pokemon.localhost/sell', async ({ page }) => {
    test.setTimeout(150_000);
    await signInOnPokemonHost(page, 'seller@e2e.test');
    await page.goto(`${pokemonBase}/sell`);
    const form = page.getByTestId('pokemon-listing-form');
    await expect(form).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-storefront-header="pokemon"]')).toBeVisible();
    await expect(page.locator('footer:not([data-storefront-footer])')).toHaveCount(0);
    expect(new URL(page.url()).host).toContain('pokemon.localhost');

    await page.getByRole('button', { name: /Graded slab/ }).click();
    await page.getByTestId('tcg-photo-input').setInputFiles(path.join(process.cwd(), 'public/benched-logo-black.png'));
    await expect(page.getByTestId('tcg-photo')).toHaveCount(1, { timeout: 30_000 });
    await page.getByLabel('Card or Pokémon name').fill('Charizard ex');
    await page.getByLabel(/Set \/ expansion/).fill('Scarlet & Violet 151');
    await page.getByLabel(/Card number/).fill('199/165');
    await page.getByLabel('Grading company').selectOption('PSA');
    await page.getByLabel('Grade', { exact: true }).fill('10');
    const title = `E2E Pokemon Sell ${Date.now()}`;
    await page.getByLabel('Listing title').fill(title);
    await page.getByLabel('Price (AUD)').fill('450');
    await page.getByRole('button', { name: /^Publish listing$/ }).click();

    // Publishing opens the new listing inside the Pokémon storefront.
    await expect(page).toHaveURL(/\/pokemon\/[^/]+\/[^/]+$/, { timeout: 90_000 });
    expect(new URL(page.url()).host).toContain('pokemon.localhost');
    await expect.poll(async () => (await productByTitle(title))?.status, { timeout: 30_000 }).toBe('available');
    const doc = await productByTitle(title);
    expect(doc).toMatchObject({
      category: 'Collector Cards',
      subCategory: 'Pokémon',
      storefrontId: 'pokemon',
      game: 'Pokémon',
      tcgKind: 'graded',
      cardName: 'Charizard ex',
      setName: 'Scarlet & Violet 151',
      cardNumber: '199/165',
      gradingCompany: 'PSA',
      grade: '10',
      condition: 'Graded',
      acceptsPayId: true,
      sellerId: 'e2e-seller',
    });
    expect(doc.imageUrls).toHaveLength(1);
  });
});
