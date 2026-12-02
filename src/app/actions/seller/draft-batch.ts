'use server';

/**
 * Batch edit and discard for the draft review grid (/sell/drafts-review).
 *
 * Every draft is checked on the server: the caller must own it (admins may edit any),
 * and it must still be an unpublished draft. Writes go in Firestore batches well under
 * the 500-write limit, and any draft that fails is reported back by id, never dropped.
 */
import { firestoreDb as db, auth as adminAuth } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireUidFromToken } from '@/lib/firebase/session-user';
import { isCardCategory, isCoinCategory } from '@/lib/constants/marketplace';
import { CONDITIONS } from '@/lib/listing-wizard/steps';
import {
    validateBatchPatch, buildDraftUpdate, chunk, uniqueIds, MAX_BATCH_WRITES,
} from '@/lib/bulk/batch-edit';

export interface BatchDraftResult {
    /** Ids that were written. */
    done: string[];
    /** Id → plain-words reason for every draft that was not written. */
    errors: Record<string, string>;
}

const READ_CHUNK = 100;

async function callerContext(idToken: string) {
    const uid = await requireUidFromToken(idToken);
    let isAdmin = false;
    try {
        const role = (await adminAuth.getUser(uid)).customClaims?.role;
        isAdmin = role === 'admin' || role === 'superadmin';
    } catch { /* treat as a normal seller */ }
    return { uid, isAdmin };
}

/** Why the caller can't change this doc, or null if they can. */
function ownDraftProblem(data: any, uid: string, isAdmin: boolean): string | null {
    if (!data) return 'Draft not found.';
    if (data.sellerId !== uid && data.userId !== uid && !isAdmin) return 'You do not own this listing.';
    if (data.isDraft !== true || (data.status && data.status !== 'draft')) return 'Already published or no longer a draft.';
    return null;
}

/**
 * Read drafts in chunks, build one write per draft with `build` (which may throw for that
 * draft only), and commit in batches. A failed commit marks just that batch's drafts.
 */
async function runBatch(
    ids: string[],
    uid: string,
    isAdmin: boolean,
    build: (data: any) => Record<string, any>,
): Promise<BatchDraftResult> {
    const done: string[] = [];
    const errors: Record<string, string> = {};
    let pending: { ref: any; id: string; update: Record<string, any> }[] = [];

    const flush = async () => {
        if (!pending.length) return;
        const items = pending;
        pending = [];
        try {
            const batch = db.batch();
            items.forEach((it) => batch.update(it.ref, it.update));
            await batch.commit();
            items.forEach((it) => done.push(it.id));
        } catch (e: any) {
            const msg = `Save failed: ${String(e?.message || 'unknown error').slice(0, 200)}`;
            items.forEach((it) => { errors[it.id] = msg; });
        }
    };

    for (const part of chunk(ids, READ_CHUNK)) {
        let snaps: any[];
        try {
            snaps = await db.getAll(...part.map((id) => db.collection('products').doc(id)));
        } catch (e: any) {
            part.forEach((id) => { errors[id] = `Could not load draft: ${String(e?.message || 'unknown error').slice(0, 200)}`; });
            continue;
        }
        snaps.forEach((snap: any, i: number) => {
            const id = part[i];
            const data = snap?.exists ? snap.data() : null;
            const problem = ownDraftProblem(data, uid, isAdmin);
            if (problem) { errors[id] = problem; return; }
            try {
                pending.push({ ref: snap.ref, id, update: { ...build(data), updatedAt: FieldValue.serverTimestamp() } });
            } catch (e: any) {
                errors[id] = String(e?.message || 'Invalid change for this draft.');
            }
        });
        if (pending.length >= MAX_BATCH_WRITES - READ_CHUNK) await flush();
    }
    await flush();
    return { done, errors };
}

/** Apply the same change to many drafts (price, tier, multi-buy, offers, bidding, pickup, brand…). */
export async function batchUpdateDraftsAction(draftIds: string[], patch: unknown, idToken: string): Promise<BatchDraftResult> {
    const ids = uniqueIds(draftIds);
    if (!ids.length) throw new Error('Select drafts to change.');
    const { uid, isAdmin } = await callerContext(idToken);
    const valid = validateBatchPatch(patch, CONDITIONS['Collector Cards']);
    return runBatch(ids, uid, isAdmin, (data) => buildDraftUpdate(valid, data, isCardCategory(data.category) || isCoinCategory(data.category)));
}

/**
 * Discard drafts. A soft delete (status 'deleted'), the same as deleting a listing from
 * the dashboard, so an admin can still recover one. Never touches published listings.
 */
export async function discardDraftsAction(draftIds: string[], idToken: string): Promise<BatchDraftResult> {
    const ids = uniqueIds(draftIds);
    if (!ids.length) throw new Error('Select drafts to discard.');
    const { uid, isAdmin } = await callerContext(idToken);
    return runBatch(ids, uid, isAdmin, () => ({ status: 'deleted', isDraft: false, deletedAt: FieldValue.serverTimestamp() }));
}
