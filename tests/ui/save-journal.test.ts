// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../../src/state/store";
import {
  JOURNAL_KEY,
  closeSaveConnection,
  loadState,
  saveState,
  saveStateNow,
} from "../../src/state/save";

function brokenIndexedDb() {
  return {
    open() {
      const request: { onerror?: () => void } = {};
      setTimeout(() => request.onerror?.(), 0);
      return request;
    },
  };
}

beforeEach(() => {
  closeSaveConnection();
  (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("журнал закрытия вкладки", () => {
  it("пишется синхронно и обновляет метку времени", () => {
    const state = createInitialState();
    state.resources.ice = 55;
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);

    saveStateNow(state);

    const raw = localStorage.getItem(JOURNAL_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed).toEqual(state);
    expect(parsed.lastSeenAt).toBe(1_800_000_000_000);
  });

  it("при загрузке выбирается более свежий журнал", async () => {
    const state = createInitialState();
    state.resources.regolith = 100;
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    await saveState(state);

    state.resources.regolith = 250;
    vi.spyOn(Date, "now").mockReturnValue(2_000);
    saveStateNow(state);

    const loaded = await loadState();
    expect(loaded!.resources.regolith).toBe(250);
    expect(loaded!.lastSeenAt).toBe(2_000);
  });

  it("старый журнал не затирает основной сейв", async () => {
    const state = createInitialState();
    state.resources.regolith = 100;
    vi.spyOn(Date, "now").mockReturnValue(2_000);
    saveStateNow(state);

    state.resources.regolith = 250;
    vi.spyOn(Date, "now").mockReturnValue(3_000);
    await saveState(state);

    const loaded = await loadState();
    expect(loaded!.resources.regolith).toBe(250);
    expect(loaded!.lastSeenAt).toBe(3_000);
  });

  it("используется, если основной сейв отсутствует", async () => {
    const state = createInitialState();
    state.aiName = "Нора";
    saveStateNow(state);
    expect((await loadState())!.aiName).toBe("Нора");
  });

  it("битый журнал игнорируется и удаляется", async () => {
    const state = createInitialState();
    state.resources.helium3 = 21;
    await saveState(state);

    for (const broken of ["{oops", "[]", "null", '{"lastSeenAt":"x","version":6}']) {
      localStorage.setItem(JOURNAL_KEY, broken);
      const loaded = await loadState();
      expect(loaded!.resources.helium3).toBe(21);
      expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    }
  });

  it("без localStorage игра продолжает работать", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const state = createInitialState();
    state.resources.ice = 33;
    await saveState(state);

    vi.stubGlobal("localStorage", undefined);
    expect(() => saveStateNow(state)).not.toThrow();
    expect((await loadState())!.resources.ice).toBe(33);
    expect(warn).not.toHaveBeenCalled();
  });

  it("переполнение хранилища не ломает игру", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const state = createInitialState();

    expect(() => saveStateNow(state)).not.toThrow();
    expect(warn).toHaveBeenCalledWith("journal save failed", expect.any(Error));
    expect(await loadState()).toBeNull();
  });

  it("спасает игру, если IndexedDB недоступен", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const state = createInitialState();
    state.sol = 7;
    saveStateNow(state);
    vi.stubGlobal("indexedDB", brokenIndexedDb());

    const loaded = await loadState();

    expect(loaded!.sol).toBe(7);
    expect(warn).toHaveBeenCalledWith("load failed", undefined);
  });
});
