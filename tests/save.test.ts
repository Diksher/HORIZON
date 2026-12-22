import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, type GameState } from "../src/state/store";
import {
  BACKUP_KEY,
  backupState,
  closeSaveConnection,
  loadState,
  saveState,
} from "../src/state/save";

const DB_NAME = "horizon";
const STORE = "state";

async function readRaw(key: string): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

function brokenIndexedDb() {
  return {
    open() {
      const request: { onerror?: () => void; onsuccess?: () => void } = {};
      setTimeout(() => request.onerror?.(), 0);
      return request;
    },
  };
}

beforeEach(() => {
  // Каждый тест получает чистую базу и новое соединение.
  closeSaveConnection();
  (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("сохранение в IndexedDB", () => {
  it("сохраняет и загружает состояние без потерь", async () => {
    const state = createInitialState();
    state.sol = 4;
    state.aiName = "Нора";
    state.resources.regolith = 321.5;

    await saveState(state);
    const loaded = await loadState();

    expect(loaded).toEqual(state);
    expect(loaded).not.toBe(state);
  });

  it("обновляет метку времени для офлайн-догона", async () => {
    const state = createInitialState();
    state.lastSeenAt = 1;
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    await saveState(state);
    expect(state.lastSeenAt).toBe(1_800_000_000_000);
    expect((await loadState())!.lastSeenAt).toBe(1_800_000_000_000);
  });

  it("быстрые автосейвы записываются по порядку: побеждает последний", async () => {
    const state = createInitialState();
    state.resources.regolith = 111;
    const first = saveState(state);
    state.resources.regolith = 222;
    const second = saveState(state);
    state.resources.regolith = 333;
    const third = saveState(state);

    await Promise.all([first, second, third]);

    expect((await loadState())!.resources.regolith).toBe(333);
  });

  it("при открытой базе запись выдаётся синхронно — до закрытия вкладки", async () => {
    const state = createInitialState();
    await loadState();
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");

    const pending = saveState(state);

    // Транзакция создана уже внутри вызова, без ожидания промисов.
    expect(transaction).toHaveBeenCalledTimes(1);
    await pending;
    expect(transaction).toHaveBeenCalledTimes(1);
    expect((await loadState())!.version).toBe(state.version);
  });

  it("быстрые автосейвы при открытой базе тоже сохраняют порядок", async () => {
    const state = createInitialState();
    await loadState();
    state.resources.regolith = 1;
    const first = saveState(state);
    state.resources.regolith = 2;
    const second = saveState(state);
    state.resources.regolith = 3;
    const third = saveState(state);

    await Promise.all([first, second, third]);

    expect((await loadState())!.resources.regolith).toBe(3);
  });

  it("запись не зависит от изменений состояния после вызова", async () => {
    const state = createInitialState();
    state.resources.regolith = 100;
    const pending = saveState(state);
    // Симуляция продолжает тикать, пока запись ещё в очереди.
    state.resources.regolith = 999;
    state.orders.push({
      id: "order-1",
      facilityId: "command",
      kind: "inspect",
      title: "Осмотреть модуль",
      crew: 1,
      shiftsTotal: 1,
      shiftsLeft: 1,
      progressMs: 0,
      produced: 0,
      repeat: false,
      status: "active",
    });

    await pending;

    const loaded = (await loadState())!;
    expect(loaded.resources.regolith).toBe(100);
    expect(loaded.orders).toHaveLength(0);
  });

  it("без сейва загрузка возвращает null", async () => {
    expect(await loadState()).toBeNull();
  });

  it("ошибка записи не ломает игру", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", brokenIndexedDb());
    const state = createInitialState();

    await expect(saveState(state)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("save failed", undefined);

    // Очередь продолжает работать после сбоя.
    vi.unstubAllGlobals();
    await saveState(state);
    expect((await loadState())!.version).toBe(state.version);
  });

  it("ошибка чтения возвращает null", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", brokenIndexedDb());
    expect(await loadState()).toBeNull();
    expect(warn).toHaveBeenCalledWith("load failed", undefined);
  });

  it("работает без structuredClone", async () => {
    const state = createInitialState();
    state.aiName = "Ада";
    // Снимок берётся синхронно внутри saveState; сама запись пойдёт позже.
    vi.stubGlobal("structuredClone", undefined);
    const pending = saveState(state);
    vi.unstubAllGlobals();
    await pending;
    expect((await loadState())!.aiName).toBe("Ада");
  });

  it("незаписываемое состояние не блокирует очередь", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const broken = createInitialState();
    // structuredClone не умеет копировать функции.
    (broken as unknown as { callback?: unknown }).callback = () => undefined;

    await expect(saveState(broken)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("save snapshot failed", expect.any(Error));

    const state = createInitialState();
    state.resources.ice = 77;
    await saveState(state);
    expect((await loadState())!.resources.ice).toBe(77);
  });
});

describe("резервная копия более новой версии", () => {
  it("хранится отдельно и не затрагивает основной сейв", async () => {
    const newer = createInitialState() as GameState & { futureField?: string };
    newer.version = 7;
    newer.futureField = "данные новой версии";
    newer.resources.helium3 = 42;

    await backupState(newer);

    expect(await loadState()).toBeNull();
    expect(await readRaw(BACKUP_KEY)).toEqual(newer);
  });

  it("основной сейв не меняет копию", async () => {
    const newer = createInitialState();
    newer.version = 7;
    newer.sol = 10;
    await backupState(newer);

    const current = createInitialState();
    current.sol = 2;
    await saveState(current);

    expect((await loadState())!.sol).toBe(2);
    expect(await readRaw(BACKUP_KEY)).toMatchObject({ version: 7, sol: 10 });
  });
});
