import type { GameState } from "./store";

const DB_NAME = "horizon";
const STORE = "state";
const KEY = "game";
/** Копия сейва из более новой версии игры: старый билд не должен её затирать. */
export const BACKUP_KEY = "game-newer-backup";
/**
 * Журнал закрытия в localStorage. IndexedDB не успевает зафиксировать запись,
 * если вкладка уничтожается, пока транзакция ещё стоит в очереди; localStorage
 * пишется синхронно и переживает закрытие страницы.
 */
export const JOURNAL_KEY = "horizon-journal";

/**
 * Соединение с базой держится открытым всю сессию. Благодаря этому запись
 * создаётся синхронно внутри вызова — в том числе в обработчике закрытия
 * вкладки, где любое ожидание (открытие базы, очередь промисов) может не
 * успеть до уничтожения страницы.
 *
 * Порядок записей гарантирует сам IndexedDB: транзакции одного хранилища
 * выполняются в порядке создания, поэтому последний снимок побеждает.
 * Через асинхронное открытие проходят только записи, сделанные до готовности
 * соединения или после его потери; они ждут своей очереди (pendingWrites).
 */
let db: IDBDatabase | null = null;
let opening: Promise<IDBDatabase> | null = null;
let pendingWrites = 0;

function openDb(): Promise<IDBDatabase> {
  if (db) return Promise.resolve(db);
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => closeSaveConnection();
        database.onclose = () => {
          if (db === database) db = null;
        };
        db = database;
        opening = null;
        resolve(database);
      };
      request.onerror = () => {
        opening = null;
        reject(request.error);
      };
    });
  }
  return opening;
}

/** Закрывает соединение: следующая запись или чтение откроют базу заново. */
export function closeSaveConnection(): void {
  const database = db;
  db = null;
  opening = null;
  database?.close();
}

function cloneState(state: GameState): GameState {
  if (typeof structuredClone === "function") return structuredClone(state);
  // GameState состоит из plain data; fallback для старых браузеров.
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function putRecord(
  database: IDBDatabase,
  key: string,
  snapshot: GameState
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(snapshot, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function enqueueWrite(key: string, state: GameState, label: string): Promise<void> {
  let snapshot: GameState;
  try {
    snapshot = cloneState(state);
  } catch (error) {
    console.warn(`${label} snapshot failed`, error);
    return Promise.resolve();
  }

  if (db && pendingWrites === 0) {
    try {
      return putRecord(db, key, snapshot).catch((error) => {
        console.warn(`${label} failed`, error);
      });
    } catch {
      // Соединение закрыто (например, база обновлена в другой вкладке) —
      // переоткрываем ниже, сохраняя порядок записей.
      closeSaveConnection();
    }
  }

  pendingWrites += 1;
  return openDb()
    .then((database) => putRecord(database, key, snapshot))
    .catch((error) => {
      console.warn(`${label} failed`, error);
    })
    .finally(() => {
      pendingWrites -= 1;
    });
}

export function saveState(state: GameState): Promise<void> {
  // Метка времени сохраняется вместе с snapshot: по ней считается
  // автономный прогресс колонии при следующем открытии игры.
  state.lastSeenAt = Date.now();
  return enqueueWrite(KEY, state, "save");
}

/** Сохраняет исходный сейв более новой версии отдельно от основного слота. */
export function backupState(state: GameState): Promise<void> {
  return enqueueWrite(BACKUP_KEY, state, "backup");
}

/**
 * Синхронно сохраняет состояние в журнал. Вызывается при скрытии и закрытии
 * вкладки: игра продолжается после возвращения с того же состояния.
 */
export function saveStateNow(state: GameState): void {
  state.lastSeenAt = Date.now();
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("journal save failed", error);
  }
}

function readJournal(): GameState | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(JOURNAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GameState> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.lastSeenAt !== "number" ||
      typeof parsed.version !== "number"
    ) {
      localStorage.removeItem(JOURNAL_KEY);
      return null;
    }
    return parsed as GameState;
  } catch {
    try {
      localStorage.removeItem(JOURNAL_KEY);
    } catch {
      // Хранилище недоступно — журнал просто игнорируется.
    }
    return null;
  }
}

async function readStored(): Promise<GameState | null> {
  const database = await openDb();
  return new Promise<GameState | null>((resolve, reject) => {
    const tx = database.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(KEY);
    request.onsuccess = () => resolve((request.result as GameState) ?? null);
    request.onerror = () => reject(request.error);
  });
}

/** Возвращает более свежий из двух сейвов: основного и журнала закрытия. */
export async function loadState(): Promise<GameState | null> {
  let stored: GameState | null = null;
  try {
    stored = await readStored();
  } catch (e) {
    console.warn("load failed", e);
  }
  const journal = readJournal();
  if (journal && (!stored || journal.lastSeenAt > (stored.lastSeenAt ?? 0))) {
    return journal;
  }
  return stored;
}
