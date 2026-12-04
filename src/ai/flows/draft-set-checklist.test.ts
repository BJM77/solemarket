import { describe, expect, it } from 'vitest';
import { checklistPrompt, draftSetChecklist } from './draft-set-checklist';

const set = { year: '2023-24', setName: 'Panini Prizm', category: 'basketball' as const };
const env = { GEMINI_API_KEY: 'test' };

describe('draftSetChecklist', () => {
  it('needs a key', async () => {
    expect(await draftSetChecklist(set, { env: {} })).toEqual({ ok: false, error: expect.stringMatching(/not set up/) });
  });
  it('asks for the base set only and cleans the result', async () => {
    let seen = '';
    const r = await draftSetChecklist(set, {
      env, models: ['m1'],
      generate: async (prompt) => { seen = prompt; return { output: { cards: [{ number: '#1', name: 'LeBron James', team: 'Lakers' }, { number: '1', name: 'dup' }, { number: '2', name: 'Wemby', rookie: true }], confident: false } }; },
    });
    expect(seen).toContain('2023-24 Panini Prizm Basketball');
    expect(checklistPrompt(set)).toMatch(/Never invent/);
    expect(r).toEqual({ ok: true, confident: false, entries: [{ number: '1', name: 'LeBron James', note: 'Lakers' }, { number: '2', name: 'Wemby', rookie: true }] });
  });
  it('returns a plain error when the AI fails or knows nothing', async () => {
    expect(await draftSetChecklist(set, { env, models: ['m1'], generate: async () => ({ output: { cards: [] } }) })).toMatchObject({ ok: false, error: expect.stringMatching(/did not know/) });
    expect(await draftSetChecklist(set, { env, models: ['m1'], generate: async () => { throw new Error('boom'); } })).toMatchObject({ ok: false, error: expect.stringMatching(/could not draft/) });
  });
});
