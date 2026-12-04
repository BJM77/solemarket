'use server';
/**
 * Set tracker server actions (on top of My Collection). Every call verifies the caller's ID
 * token and only touches users/{uid}/tracked_sets for that uid (Admin SDK). Benched listings
 * are read from the shared cached listing read (public data only). Other people's collections
 * are never read.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { firestoreDb as db } from '@/lib/firebase/admin';
import { requireUidFromToken } from '@/lib/firebase/session-user';
import { checkRateLimit } from '@/lib/rate-limit-guard';
import { serializeFirestoreData } from '@/lib/utils/serialization';
import { getSetTrackerListings } from '@/lib/collection/set-listings.server';
import {
  buildSetRows, CHECKLIST_SOURCES, filterPokemonSets, friendlySetError, MAX_CHECKLIST, MAX_TRACKED_SETS, parseChecklistText,
  sanitizeEntries, sanitizeSetInput, SET_CATEGORIES, suggestSets, trackedSetKey, validateSetInput,
  type ChecklistRow, type ChecklistSource, type OwnedLite, type PokemonSetLite, type SetCategory, type SetProgress, type TrackedSet,
} from '@/lib/collection/sets';

type Fail = { success: false; error: string };
const fail = (e: unknown): Fail => ({ success: false, error: friendlySetError(e) });

const setsCol = (uid: string) => db.collection('users').doc(uid).collection('tracked_sets');
const itemsCol = (uid: string) => db.collection('users').doc(uid).collection('collection');

export interface TrackedSetSummary {
  id: string;
  year: string;
  setName: string;
  category: SetCategory;
  checklistSource: ChecklistSource;
  checklistComplete: boolean;
  progress: SetProgress;
}

function toSet(id: string, uid: string, raw: any): TrackedSet {
  const d = serializeFirestoreData(raw || {});
  const input = sanitizeSetInput(d);
  return {
    ...input,
    id,
    ownerId: uid,
    checklist: sanitizeEntries(d.checklist),
    checklistSource: (CHECKLIST_SOURCES as readonly string[]).includes(d.checklistSource) ? d.checklistSource : 'community',
    checklistComplete: d.checklistComplete === true,
    pokemonSetId: d.pokemonSetId || null,
    createdAt: d.createdAt || null,
    updatedAt: d.updatedAt || null,
  };
}

async function loadOwned(uid: string): Promise<OwnedLite[]> {
  const snap = await itemsCol(uid).select('title', 'set', 'brand', 'year', 'cardNumber', 'player', 'parallel', 'status', 'frontImageUrl', 'subCategory').limit(2000).get();
  return snap.docs.map((d: any) => {
    const x = d.data() || {};
    const year = Number(x.year);
    return {
      id: d.id, title: String(x.title || ''), set: String(x.set || ''), brand: String(x.brand || ''),
      year: Number.isFinite(year) && year > 1800 ? year : null, cardNumber: String(x.cardNumber || ''), player: String(x.player || ''),
      parallel: String(x.parallel || ''), status: x.status === 'sold' ? 'sold' : x.status === 'for-sale' ? 'for-sale' : 'owned',
      frontImageUrl: String(x.frontImageUrl || ''), subCategory: String(x.subCategory || ''),
    } as OwnedLite;
  });
}

async function loadOwnSet(uid: string, id: string) {
  if (!id || typeof id !== 'string' || id.includes('/') || id.length > 100) throw new Error('Set not found.');
  const ref = setsCol(uid).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Set not found.');
  return { ref, set: toSet(snap.id, uid, snap.data()) };
}

/** Tracked sets with progress, plus suggestions from the owner's collection. */
export async function listTrackedSetsAction(idToken: string): Promise<{ success: true; sets: TrackedSetSummary[]; suggestions: ReturnType<typeof suggestSets> } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const [snap, owned, listings] = await Promise.all([setsCol(uid).orderBy('createdAt', 'desc').limit(MAX_TRACKED_SETS).get(), loadOwned(uid), getSetTrackerListings()]);
    const sets = snap.docs.map((d: any) => toSet(d.id, uid, d.data()));
    const summaries = sets.map((s: TrackedSet) => ({
      id: s.id, year: s.year, setName: s.setName, category: s.category, checklistSource: s.checklistSource, checklistComplete: s.checklistComplete,
      progress: buildSetRows(s, owned, listings).progress,
    }));
    return { success: true, sets: summaries, suggestions: suggestSets(owned, sets) };
  } catch (e) {
    return fail(e);
  }
}

/** One set's checklist grid (owned / missing / for sale on Benched). */
export async function getTrackedSetAction(idToken: string, id: string): Promise<{ success: true; set: TrackedSet; rows: ChecklistRow[]; progress: SetProgress; communityAdded: number } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const [{ set }, owned, listings] = await Promise.all([loadOwnSet(uid, id), loadOwned(uid), getSetTrackerListings()]);
    const { rows, progress, communityAdded } = buildSetRows(set, owned, listings);
    return { success: true, set, rows, progress, communityAdded };
  } catch (e) {
    return fail(e);
  }
}

/** Start tracking a set. Tracking the same set twice returns the existing one. */
export async function trackSetAction(idToken: string, input: Record<string, unknown>): Promise<{ success: true; id: string } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!(await checkRateLimit('set-track', { limit: 30, windowSeconds: 600, identifier: uid }))) {
      return { success: false, error: 'Too many changes in a short time. Wait a minute and try again.' };
    }
    const s = sanitizeSetInput(input || {});
    if (!(SET_CATEGORIES as readonly string[]).includes(s.category)) throw new Error('Pick a category.');
    const problem = validateSetInput(s);
    if (problem) return { success: false, error: problem };
    const id = trackedSetKey(s);
    const ref = setsCol(uid).doc(id);
    if ((await ref.get()).exists) return { success: true, id };
    const count = (await setsCol(uid).count().get()).data().count;
    if (count >= MAX_TRACKED_SETS) return { success: false, error: `You can track up to ${MAX_TRACKED_SETS} sets. Stop tracking one first.` };
    await ref.set({
      ...s, ownerId: uid, checklist: [], checklistSource: 'community', checklistComplete: false, pokemonSetId: null,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true, id };
  } catch (e) {
    return fail(e);
  }
}

export async function untrackSetAction(idToken: string, id: string): Promise<{ success: true } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { ref } = await loadOwnSet(uid, id);
    await ref.delete();
    return { success: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Save a pasted checklist (or an AI draft the customer checked). `complete` is the customer
 * saying "this is the whole set"; otherwise cards seen on Benched still get added on top.
 */
export async function saveChecklistAction(
  idToken: string, id: string, text: string, opts: { source?: 'import' | 'ai'; complete?: boolean } = {},
): Promise<{ success: true; saved: number; skipped: number; duplicates: number } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    if (!(await checkRateLimit('set-checklist', { limit: 30, windowSeconds: 600, identifier: uid }))) {
      return { success: false, error: 'Too many changes in a short time. Wait a minute and try again.' };
    }
    if (typeof text !== 'string' || text.length > 200_000) return { success: false, error: 'That checklist is too long. Paste up to 1,500 cards.' };
    const { ref } = await loadOwnSet(uid, id);
    const { entries, skipped, duplicates } = parseChecklistText(text, MAX_CHECKLIST);
    const source: ChecklistSource = entries.length ? (opts.source === 'ai' ? 'ai' : 'import') : 'community';
    await ref.set({
      checklist: entries, checklistSource: source, checklistComplete: entries.length > 0 && opts.complete === true,
      pokemonSetId: null, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { success: true, saved: entries.length, skipped, duplicates };
  } catch (e) {
    return fail(e);
  }
}

/** AI draft of the base checklist. Not saved: the client puts it in the paste box to check first. */
export async function draftChecklistWithAIAction(idToken: string, id: string): Promise<{ success: true; text: string; count: number; confident: boolean } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { set } = await loadOwnSet(uid, id);
    if (!(await checkRateLimit('set-ai-draft', { limit: 5, windowSeconds: 3600, identifier: uid }))) {
      return { success: false, error: 'You have used the AI draft a few times this hour. Try again later, or paste a checklist.' };
    }
    const { draftSetChecklist } = await import('@/ai/flows/draft-set-checklist');
    const { checklistToText } = await import('@/lib/collection/sets');
    const r = await draftSetChecklist(set);
    if (!r.ok) return { success: false, error: r.error };
    return { success: true, text: checklistToText(r.entries), count: r.entries.length, confident: r.confident };
  } catch (e) {
    return fail(e);
  }
}

export async function searchPokemonSetsAction(idToken: string, q: string): Promise<{ success: true; sets: PokemonSetLite[] } | Fail> {
  try {
    await requireUidFromToken(idToken);
    const { getPokemonSets } = await import('@/lib/collection/pokemon-sets.server');
    return { success: true, sets: filterPokemonSets(await getPokemonSets(), String(q || '').slice(0, 60)) };
  } catch (e) {
    console.warn('[set-tracker] Pokémon set search failed', e);
    return { success: false, error: 'The Pokémon card list service is not answering. Try again in a minute.' };
  }
}

/** Replace the checklist with the official list for a Pokémon set (marked complete). */
export async function importPokemonChecklistAction(idToken: string, id: string, pokemonSetId: string): Promise<{ success: true; saved: number } | Fail> {
  try {
    const uid = await requireUidFromToken(idToken);
    const { ref } = await loadOwnSet(uid, id);
    if (!(await checkRateLimit('set-pokemon-import', { limit: 20, windowSeconds: 3600, identifier: uid }))) {
      return { success: false, error: 'Too many imports this hour. Try again later.' };
    }
    const { getPokemonSetChecklist } = await import('@/lib/collection/pokemon-sets.server');
    let entries;
    try { entries = await getPokemonSetChecklist(String(pokemonSetId || '')); } catch (e) {
      console.warn('[set-tracker] Pokémon import failed', e);
      return { success: false, error: 'The Pokémon card list service is not answering. Try again in a minute.' };
    }
    if (!entries.length) return { success: false, error: 'That set has no cards listed yet.' };
    await ref.set({ checklist: entries.slice(0, MAX_CHECKLIST), checklistSource: 'pokemontcg', checklistComplete: true, pokemonSetId, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { success: true, saved: Math.min(entries.length, MAX_CHECKLIST) };
  } catch (e) {
    return fail(e);
  }
}
