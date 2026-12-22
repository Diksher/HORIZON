// Повторяемые тесты игровой логики HORIZON.
// Запуск: npm test (сначала tsc компилирует src/state/*.ts в tests/.build).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  createInitialState,
  migrateLoadedState,
  GAME_VERSION,
  SHIFT_DURATION_MS,
  SHIFTS_PER_SOL,
  OFFLINE_CATCHUP_CAP_MS,
} from "./.build/state/store.js";
import {
  startOrder,
  cancelOrder,
  tick,
  catchUpOffline,
  getAvailableCrew,
} from "./.build/state/simulation.js";
import {
  startShipyardOrder,
  launchMission,
  repairShip,
  upgradeShip,
  cancelMission,
  getShip,
} from "./.build/state/space.js";
import {
  nameAi,
  resolveNarrativeChoice,
  getCurrentNarrativeEvent,
  getAiRecommendation,
  getAiRewardMultiplier,
} from "./.build/state/narrative.js";
import { saveState, loadState } from "./.build/state/save.js";

const HOUR_MS = 60 * 60 * 1000;

// --- Mock IndexedDB для save.ts (очередь записей, snapshot, порядок) ---
function installMockIndexedDB() {
  const stored = new Map();
  const writes = [];
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => undefined,
    close: () => undefined,
    transaction: () => {
      const tx = {};
      tx.objectStore = () => ({
        put(value, key) {
          writes.push(structuredClone(value));
          stored.set(key, structuredClone(value));
          setTimeout(() => tx.oncomplete?.(), 4);
        },
        get(key) {
          const req = {};
          setTimeout(() => {
            req.result = stored.get(key);
            req.onsuccess?.();
          }, 0);
          return req;
        },
      });
      return tx;
    },
  };
  globalThis.indexedDB = {
    open() {
      const req = {};
      setTimeout(() => {
        req.result = db;
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
  return { stored, writes };
}

describe("автономная работа колонии (реальное время)", () => {
  it("час работы без кликов даёт ресурсы и завершённые смены", () => {
    const state = createInitialState();
    assert.equal(startOrder(state, "extractRegolith", "extractor", { repeat: true }), true);
    assert.equal(startOrder(state, "generatePower", "solar", { repeat: true }), true);
    const before = { ...state.resources };
    const summary = tick(state, HOUR_MS);
    assert.ok(summary.shiftsCompleted >= 11, `смен: ${summary.shiftsCompleted}`);
    assert.ok(state.resources.regolith > before.regolith, "реголит вырос");
    assert.ok(state.resources.energy > 0, "энергия не ушла в ноль при выработке");
    assert.ok(state.sol >= 4, `сол после часа: ${state.sol}`);
  });

  it("циклическая работа перезапускается сама и не раздувает историю", () => {
    const state = createInitialState();
    startOrder(state, "extractRegolith", "extractor", { repeat: true });
    startOrder(state, "generatePower", "solar", { repeat: true });
    const summary = tick(state, 24 * HOUR_MS);
    assert.ok(summary.renewed > 0, "циклы перезапускались");
    assert.ok(state.orders.length <= 45, `история ограничена: ${state.orders.length}`);
    assert.ok(state.orders.some((o) => o.status === "active"), "цикл всё ещё идёт");
  });

  it("отмена работы освобождает экипаж", () => {
    const state = createInitialState();
    startOrder(state, "extractRegolith", "extractor");
    assert.equal(getAvailableCrew(state), 4);
    const order = state.orders.find((o) => o.status === "active");
    assert.equal(cancelOrder(state, order.id), true);
    assert.equal(getAvailableCrew(state), 6);
  });

  it("повреждённая фаза смены не зацикливает tick", () => {
    const state = createInitialState();
    state.shiftElapsedMs = SHIFT_DURATION_MS; // ровно граница
    const summary = tick(state, SHIFT_DURATION_MS);
    assert.ok(summary.shiftsCompleted >= 1);
    assert.ok(Number.isFinite(state.shiftElapsedMs));
    state.shiftElapsedMs = Number.NaN;
    assert.doesNotThrow(() => tick(state, SHIFT_DURATION_MS));
    state.lastSeenAt = Number.NaN;
    assert.doesNotThrow(() => catchUpOffline(state, Date.now()));
  });
});

describe("сценарий «закрыл игру → открыл через час»", () => {
  it("офлайн-догон начисляет прогресс и пишет сводку", () => {
    const state = createInitialState();
    startOrder(state, "extractRegolith", "extractor", { repeat: true });
    startOrder(state, "generatePower", "solar", { repeat: true });
    const regolithBefore = state.resources.regolith;
    // Игрок закрыл игру на час: lastSeenAt — час назад.
    state.lastSeenAt = Date.now() - HOUR_MS;
    const summary = catchUpOffline(state, Date.now());
    assert.ok(summary, "догон вернул сводку");
    assert.ok(summary.shiftsCompleted >= 11);
    assert.ok(state.resources.regolith > regolithBefore, "ресурсы накопились офлайн");
    assert.ok(
      state.log.some((e) => e.text.includes("Пока вас не было")),
      "в журнале есть сводка возвращения"
    );
  });

  it("догон ограничен 72 часами", () => {
    const state = createInitialState();
    startOrder(state, "extractRegolith", "extractor", { repeat: true });
    startOrder(state, "generatePower", "solar", { repeat: true });
    state.lastSeenAt = Date.now() - 10 * 24 * HOUR_MS; // 10 суток
    const summary = catchUpOffline(state, Date.now());
    const maxShifts = OFFLINE_CATCHUP_CAP_MS / SHIFT_DURATION_MS;
    assert.ok(summary.shiftsCompleted <= maxShifts + 1, `смен: ${summary.shiftsCompleted}`);
  });

  it("сохранение → загрузка → офлайн-прогресс (сквозной сценарий)", async () => {
    installMockIndexedDB();
    const state = createInitialState();
    startOrder(state, "extractRegolith", "extractor", { repeat: true });
    startOrder(state, "generatePower", "solar", { repeat: true });
    await saveState(state);
    // «Закрыли» игру: имитируем час отсутствия в сохранённом snapshot.
    const loaded = await loadState();
    assert.ok(loaded, "сейв загрузился");
    loaded.lastSeenAt = Date.now() - HOUR_MS;
    const regolithBefore = loaded.resources.regolith;
    const summary = catchUpOffline(loaded, Date.now());
    assert.ok(summary.shiftsCompleted >= 11);
    assert.ok(loaded.resources.regolith > regolithBefore);
    await saveState(loaded);
    const reloaded = await loadState();
    assert.ok(reloaded.resources.regolith > regolithBefore, "прогресс пережил перезапуск");
  });

  it("очередь сохранений пишет снапшоты по порядку", async () => {
    const { writes } = installMockIndexedDB();
    const state = createInitialState();
    state.resources.regolith = 111;
    const first = saveState(state);
    state.resources.regolith = 222;
    const second = saveState(state);
    await Promise.all([first, second]);
    assert.equal(writes.length, 2);
    assert.equal(writes[0].resources.regolith, 111);
    assert.equal(writes[1].resources.regolith, 222);
    const loaded = await loadState();
    assert.equal(loaded.resources.regolith, 222);
  });
});

describe("верфь, ремонт, улучшения и миссии", () => {
  it("постройка корабля завершается в реальном времени и офлайн", () => {
    const state = createInitialState();
    assert.equal(startShipyardOrder(state, "survey"), true);
    assert.equal(state.ships.length, 1);
    tick(state, 4 * SHIFT_DURATION_MS); // 4 смены = постройка разведчика
    assert.equal(state.ships.length, 2, "корабль построен");
    assert.equal(state.ships[1].class, "survey");
  });

  it("миссия приносит груз, readiness и сообщение ИИ", () => {
    const state = createInitialState();
    state.resources.energy = 200;
    const heliumBefore = state.resources.helium3;
    assert.equal(launchMission(state, "lunar-orbit"), true);
    const messagesBefore = state.aiMessages.length;
    tick(state, 2 * SHIFT_DURATION_MS);
    assert.ok(state.resources.helium3 > heliumBefore, "груз доставлен");
    assert.ok(state.readiness.wisdom >= 1, "readiness начислена");
    assert.ok(state.aiMessages.length > messagesBefore, "ИИ прокомментировал миссию");
    assert.equal(getShip(state, "ship-survey-1").status, "docked");
  });

  it("ремонт и улучшение работают через верфь", () => {
    const state = createInitialState();
    state.resources.regolith = 500;
    state.resources.ice = 200;
    state.resources.energy = 400;
    const ship = getShip(state, "ship-survey-1");
    ship.condition = 40;
    assert.equal(repairShip(state, ship.id), true);
    tick(state, 10 * SHIFT_DURATION_MS);
    assert.equal(ship.condition, 100);
    assert.equal(ship.status, "docked");
    assert.equal(upgradeShip(state, ship.id), true);
    tick(state, 10 * SHIFT_DURATION_MS);
    assert.equal(ship.upgradeLevel, 2);
  });

  it("отмена миссии возвращает корабль", () => {
    const state = createInitialState();
    state.resources.energy = 200;
    assert.equal(launchMission(state, "lunar-orbit"), true);
    const mission = state.missions.find((m) => m.status === "active");
    assert.equal(cancelMission(state, mission.id), true);
    assert.equal(getShip(state, "ship-survey-1").status, "docked");
  });
});

describe("ИИ, нарратив и readiness", () => {
  it("игрок называет ИИ, имя сохраняется и валидируется", () => {
    const state = createInitialState();
    assert.equal(nameAi(state, "  Нора  "), true);
    assert.equal(state.aiName, "Нора");
    assert.equal(nameAi(state, "   "), false);
    assert.equal(nameAi(state, "x".repeat(25)), false);
    assert.equal(state.aiName, "Нора", "невалидное имя не затирает старое");
  });

  it("цепочка «испытания на право контакта» идёт по порядку и не пропускается", () => {
    const state = createInitialState();
    assert.equal(getCurrentNarrativeEvent(state)?.id, "first-signal");
    assert.equal(resolveNarrativeChoice(state, "listen"), true);
    assert.equal(getCurrentNarrativeEvent(state)?.id, "signal-analysis");
    // Корпоративное событие ещё недоступно без миссии/сола — не пропускаем.
    assert.equal(getCurrentNarrativeEvent(state)?.id, "signal-analysis");
    assert.equal(resolveNarrativeChoice(state, "share"), true);
    assert.equal(getCurrentNarrativeEvent(state), undefined, "ждём миссию или сол 2");
    state.sol = 2;
    assert.equal(getCurrentNarrativeEvent(state)?.id, "corporation-offer");
    assert.equal(resolveNarrativeChoice(state, "refuse-corporate"), true);
    assert.equal(state.corporationDeal, "declined");
    state.sol = 5;
    assert.equal(getCurrentNarrativeEvent(state)?.id, "contact-test");
    assert.equal(resolveNarrativeChoice(state, "open-contact"), true);
    assert.equal(state.contactStatus, "open");
    assert.equal(getCurrentNarrativeEvent(state), undefined, "цепочка завершена, сэндбокс продолжается");
    // Повторное решение не применяется дважды.
    assert.equal(resolveNarrativeChoice(state, "open-contact"), false);
  });

  it("корпоративный контракт даёт ресурсы ценой канала", () => {
    const state = createInitialState();
    resolveNarrativeChoice(state, "listen");
    resolveNarrativeChoice(state, "share");
    state.sol = 2;
    const regolithBefore = state.resources.regolith;
    assert.equal(resolveNarrativeChoice(state, "accept-corporate"), true);
    assert.equal(state.corporationDeal, "accepted");
    assert.ok(state.resources.regolith > regolithBefore);
    assert.ok(state.readiness.humanity < 0, "скрытая цена зафиксирована");
  });

  it("совет ИИ реагирует на состояние колонии, шкалы скрыты", () => {
    const state = createInitialState();
    state.resources.energy = 5;
    assert.match(getAiRecommendation(state), /энерг/i);
    state.resources.energy = 300;
    assert.match(getAiRecommendation(state), /экипаж|карта|работа/i);
    // Бонус ИИ растёт от позитивных решений, но не раскрывает цифры.
    const base = getAiRewardMultiplier(createInitialState());
    state.readiness = { cooperation: 5, responsibility: 5, wisdom: 5, humanity: 5 };
    assert.ok(getAiRewardMultiplier(state) > base);
  });
});

describe("миграция сохранений", () => {
  it("старый сейв v4 переносится без сброса прогресса", () => {
    const initial = createInitialState();
    const old = {
      version: 4,
      sol: 3,
      shift: 2,
      shiftElapsedMs: 1000,
      lastSeenAt: Date.now(),
      resources: { regolith: 777, ice: 11, helium3: 3, energy: 55 },
      facilities: initial.facilities,
      orders: [],
      ships: [{ id: "ship-old", name: "Старый", class: "tug", status: "docked", condition: 80 }],
      shipyardOrders: [],
      missions: [],
      crewTotal: 6,
      mode: "base",
      selectedFacilityId: "command",
      selectedTargetId: "lunar-orbit",
      log: [],
      lastReport: "старый сейв",
    };
    const migrated = migrateLoadedState(old);
    assert.equal(migrated.version, GAME_VERSION);
    assert.equal(migrated.resources.regolith, 777, "ресурсы сохранены");
    assert.equal(migrated.sol, 3);
    assert.equal(migrated.ships[0].upgradeLevel, 1, "старым кораблям выдан уровень 1");
    assert.ok(Array.isArray(migrated.aiMessages), "новые поля добавлены");
    assert.equal(migrated.readiness.humanity, 0);
  });

  it("сол состоит из трёх смен", () => {
    assert.equal(SHIFTS_PER_SOL, 3);
    const state = createInitialState();
    tick(state, 3 * SHIFT_DURATION_MS);
    assert.equal(state.sol, 2);
    assert.equal(state.shift, 1);
  });
});
