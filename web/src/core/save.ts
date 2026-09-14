/**
 * Persistenz ueber IndexedDB: Sessions-Historie + kumulierter Basis-Bestand
 * (docs/PLAN.md §5 `core/save.ts`, §4 "Retention-Motor liegt zwischen den
 * Laeufen"). Bewusst simpel gehalten (zwei Object Stores, kein Schema-
 * Wildwuchs) - Missionen/Basis-Upgrades bauen in einer Folgesession darauf
 * auf.
 */
import type { ThreatLevel } from "./threat";

export interface SessionRecord {
  id?: number;
  endedAt: string; // ISO-Zeitstempel
  distanceM: number;
  durationS: number;
  suppliesCollected: number;
  suppliesLostToCatches: number;
  maxThreatLevel: ThreatLevel;
  timesCaught: number;
}

export interface BaseTotals {
  totalSupplies: number;
  totalDistanceM: number;
  totalRuns: number;
}

const DB_NAME = "deadrun";
const DB_VERSION = 1;
const SESSIONS_STORE = "sessions";
const BASE_STORE = "base";
const BASE_KEY = "totals";

const EMPTY_TOTALS: BaseTotals = { totalSupplies: 0, totalDistanceM: 0, totalRuns: 0 };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(BASE_STORE)) {
        db.createObjectStore(BASE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Speichert eine abgeschlossene Session und aktualisiert den Basis-Bestand. */
export async function saveSession(session: SessionRecord): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([SESSIONS_STORE, BASE_STORE], "readwrite");
      tx.objectStore(SESSIONS_STORE).add(session);

      const baseStore = tx.objectStore(BASE_STORE);
      const getRequest = baseStore.get(BASE_KEY);
      getRequest.onsuccess = () => {
        const current: BaseTotals = getRequest.result ?? EMPTY_TOTALS;
        const updated: BaseTotals = {
          totalSupplies: current.totalSupplies + session.suppliesCollected,
          totalDistanceM: current.totalDistanceM + session.distanceM,
          totalRuns: current.totalRuns + 1,
        };
        baseStore.put(updated, BASE_KEY);
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadBaseTotals(): Promise<BaseTotals> {
  const db = await openDb();
  try {
    return await new Promise<BaseTotals>((resolve, reject) => {
      const tx = db.transaction(BASE_STORE, "readonly");
      const request = tx.objectStore(BASE_STORE).get(BASE_KEY);
      request.onsuccess = () => resolve(request.result ?? EMPTY_TOTALS);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** Neueste zuerst. */
export async function loadRecentSessions(limit = 10): Promise<SessionRecord[]> {
  const db = await openDb();
  try {
    return await new Promise<SessionRecord[]>((resolve, reject) => {
      const tx = db.transaction(SESSIONS_STORE, "readonly");
      const request = tx.objectStore(SESSIONS_STORE).openCursor(null, "prev");
      const results: SessionRecord[] = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor && results.length < limit) {
          results.push(cursor.value as SessionRecord);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
