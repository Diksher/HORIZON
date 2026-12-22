import type { GameState } from "./store";

const DB_NAME = "horizon";
const STORE = "state";
const KEY = "game";

// Автосейвы могут вызываться чаще, чем завершается IndexedDB transaction.
// Очередь гарантирует, что последний вызов запишет последний snapshot.
let saveQueue: Promise<void> = Promise.resolve();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function cloneState(state: GameState): GameState {
  if (typeof structuredClone === "function") return structuredClone(state);
  // GameState состоит из plain data; fallback для старых браузеров.
  return JSON.parse(JSON.stringify(state)) as GameState;
}

async function writeState(state: GameState): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(state, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function saveState(state: GameState): Promise<void> {
  // Метка времени сохраняется вместе с snapshot: по ней считается
  // автономный прогресс колонии при следующем открытии игры.
  state.lastSeenAt = Date.now();
  let snapshot: GameState;
  try {
    snapshot = cloneState(state);
  } catch (error) {
    console.warn("save snapshot failed", error);
    return Promise.resolve();
  }
  saveQueue = saveQueue
    .then(() => writeState(snapshot))
    .catch((error) => {
      console.warn("save failed", error);
    });
  return saveQueue;
}

export async function loadState(): Promise<GameState | null> {
  try {
    const db = await openDb();
    try {
      return await new Promise<GameState | null>((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(KEY);
        req.onsuccess = () => resolve((req.result as GameState) ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch (e) {
    console.warn("load failed", e);
    return null;
  }
}
