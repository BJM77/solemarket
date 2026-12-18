/**
 * Zero-dependency native IndexedDB persistence for GradeCam multi-card sessions.
 *
 * Stores real JPEG `Blob` objects in a dedicated `blobs` store (never transient
 * `blob:` URL strings) and rehydrates fresh `URL.createObjectURL(blob)` URLs on load.
 */
import type { CapturedCardSide, MultiCardSession } from './session';

const DB_NAME = 'benched_gradecam_v2';
const SESSION_STORE = 'sessions';
const BLOB_STORE = 'blobs';
const DB_VERSION = 1;

interface StoredSideMeta {
  index: number;
  quad: CapturedCardSide['quad'];
  angleDeg: number;
  rotationDeg?: CapturedCardSide['rotationDeg'];
  quality: CapturedCardSide['quality'];
}

interface StoredSessionRecord {
  id: string;
  phase: MultiCardSession['phase'];
  createdAt: number;
  frameWidth: number;
  frameHeight: number;
  pairing: MultiCardSession['pairing'];
  fronts: StoredSideMeta[];
  backs: StoredSideMeta[];
}

function openGradeCamDb(): Promise<IDBDatabase> {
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
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        db.createObjectStore(SESSION_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE);
      }
    };
  });
}

export async function saveSession(session: MultiCardSession): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const db = await openGradeCamDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([SESSION_STORE, BLOB_STORE], 'readwrite');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };

      const blobs = tx.objectStore(BLOB_STORE);
      for (const f of session.fronts) {
        blobs.put(f.blob, `${session.id}:front:${f.index}`);
      }
      for (const b of session.backs) {
        blobs.put(b.blob, `${session.id}:back:${b.index}`);
      }

      const slim: StoredSessionRecord = {
        id: session.id,
        phase: session.phase,
        createdAt: session.createdAt,
        frameWidth: session.frameWidth,
        frameHeight: session.frameHeight,
        pairing: session.pairing,
        fronts: session.fronts.map(({ index, quad, angleDeg, rotationDeg, quality }) => ({
          index,
          quad,
          angleDeg,
          rotationDeg,
          quality,
        })),
        backs: session.backs.map(({ index, quad, angleDeg, rotationDeg, quality }) => ({
          index,
          quad,
          angleDeg,
          rotationDeg,
          quality,
        })),
      };
      tx.objectStore(SESSION_STORE).put(slim);
    });
  } catch {
    // Best-effort persistence (e.g. private browsing)
  }
}

async function hydrateRecord(db: IDBDatabase, rec: StoredSessionRecord): Promise<MultiCardSession | null> {
  const getBlob = (key: string) =>
    new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(BLOB_STORE, 'readonly');
      const req = tx.objectStore(BLOB_STORE).get(key);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => resolve(null);
    });

  const fronts: CapturedCardSide[] = [];
  for (const f of rec.fronts) {
    const blob = await getBlob(`${rec.id}:front:${f.index}`);
    if (!blob) return null;
    fronts.push({ ...f, rotationDeg: f.rotationDeg ?? 0, blob, previewUrl: URL.createObjectURL(blob) });
  }

  const backs: CapturedCardSide[] = [];
  for (const b of rec.backs) {
    const blob = await getBlob(`${rec.id}:back:${b.index}`);
    if (!blob) return null;
    backs.push({ ...b, rotationDeg: b.rotationDeg ?? 0, blob, previewUrl: URL.createObjectURL(blob) });
  }

  return {
    id: rec.id,
    phase: rec.phase,
    createdAt: rec.createdAt,
    frameWidth: rec.frameWidth,
    frameHeight: rec.frameHeight,
    pairing: rec.pairing,
    fronts,
    backs,
  };
}

export async function loadLatestSession(): Promise<MultiCardSession | null> {
  if (typeof window === 'undefined') return null;
  try {
    const db = await openGradeCamDb();
    const records = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE, 'readonly');
      const req = tx.objectStore(SESSION_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredSessionRecord[]) : []);
      req.onerror = () => reject(req.error);
    });
    if (records.length === 0) {
      db.close();
      return null;
    }
    records.sort((a, b) => b.createdAt - a.createdAt);
    const hydrated = await hydrateRecord(db, records[0]);
    db.close();
    return hydrated;
  } catch {
    return null;
  }
}

export async function clearAllGradeCamSessions(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const db = await openGradeCamDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([SESSION_STORE, BLOB_STORE], 'readwrite');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
      tx.objectStore(SESSION_STORE).clear();
      tx.objectStore(BLOB_STORE).clear();
    });
  } catch {
    // Ignore
  }
}
