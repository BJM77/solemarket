/**
 * Crash / tab-close / offline recovery for Autofast rapid scanning.
 *
 * Every scanned front+back card pair is written to IndexedDB immediately upon capture
 * and deleted only once Firestore + Storage draft/collection creation succeeds.
 * Session draft IDs are also mirrored to sessionStorage so refreshing /sell/autofast
 * preserves the seller's "Review" batch.
 */

export type AutofastPersistDest = 'listing' | 'collection';

export interface PendingAutofastJob {
  id: string;
  front: Blob;
  back: Blob;
  dest: AutofastPersistDest;
  createdAt: number;
}

const DB_NAME = 'benched_autofast_queue';
const STORE_NAME = 'pending_jobs';
const DB_VERSION = 1;
const SESSION_DRAFTS_KEY = 'benched:autofast-draft-ids';

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

export async function savePendingAutofastJob(job: PendingAutofastJob): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.objectStore(STORE_NAME).put(job);
    });
  } catch {
    // Best-effort persistence (e.g. Safari private mode)
  }
}

export async function removePendingAutofastJob(id: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.objectStore(STORE_NAME).delete(id);
    });
  } catch {
    // Ignore
  }
}

export async function listPendingAutofastJobs(): Promise<PendingAutofastJob[]> {
  if (typeof window === 'undefined') return [];
  try {
    const db = await openQueueDb();
    return await new Promise<PendingAutofastJob[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const items = Array.isArray(req.result) ? (req.result as PendingAutofastJob[]) : [];
        resolve(items.sort((a, b) => a.createdAt - b.createdAt));
      };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  } catch {
    return [];
  }
}

export async function clearPendingAutofastJobs(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.objectStore(STORE_NAME).clear();
    });
  } catch {
    // Ignore
  }
}

export function loadSessionDraftIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(SESSION_DRAFTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
}

export function saveSessionDraftIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(ids));
    window.sessionStorage.setItem(SESSION_DRAFTS_KEY, JSON.stringify(unique));
  } catch {
    // Ignore
  }
}
