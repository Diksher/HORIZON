import type { GameState } from "./store";

const DB_NAME = "horizon";
const STORE = "state";
const KEY = "game";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveState(state: GameState): Promise<void> {
  try {
    // Метка времени сохраняется вместе с состоянием: по ней считается
    // автономный прогресс колонии при следующем открытии игры.
    state.lastSeenAt = Date.now();
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(state, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    console.warn("save failed", e);
  }
}

export async function loadState(): Promise<GameState | null> {
  try {
    const db = await openDb();
    const result = await new Promise<GameState | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve((req.result as GameState) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch (e) {
    console.warn("load failed", e);
    return null;
  }
}
