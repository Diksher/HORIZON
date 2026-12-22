import { describe, expect, it } from "vitest";
import {
  ENERGY_CAP,
  GAME_VERSION,
  OFFLINE_CATCHUP_CAP_MS,
  SAVE_COMPATIBLE_VERSION,
  SHIFT_DURATION_MS,
  SHIFTS_PER_SOL,
  createInitialState,
  migrateLoadedState,
  type GameState,
} from "../src/state/store";

/** Сейв эпохи M2/M3: без полей ИИ, уровней кораблей и операций верфи. */
function legacySave(): Partial<GameState> {
  return {
    version: 4,
    sol: 3,
    shift: 2,
    shiftElapsedMs: 12_000,
    lastSeenAt: 1_700_000_000_000,
    resources: { regolith: 500, ice: 60, helium3: 10, energy: 90 },
    facilities: [
      {
        id: "command",
        name: "Командный модуль",
        kind: "command",
        condition: 90,
        status: "nominal",
        powerDraw: 2,
      },
    ],
    orders: [
      {
        id: "order-old",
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
      },
    ],
    ships: [
      {
        id: "ship-survey-1",
        name: "Горизонт-1",
        class: "survey",
        status: "docked",
        condition: 80,
      },
    ],
    shipyardOrders: [
      {
        id: "repair-1",
        shipClass: "survey",
        durationMs: 600_000,
        remainingMs: 300_000,
        status: "active",
        operation: "repair",
        shipId: "ship-survey-1",
      },
    ],
    missions: [],
    crewTotal: 8,
    mode: "base",
    selectedFacilityId: "command",
    selectedTargetId: "lagrange",
    log: [{ id: 7, sol: 3, shift: 2, text: "Старая запись", tone: "info" }],
    lastReport: "Старый отчёт",
  };
}

describe("начальное состояние", () => {
  it("создаёт рабочую колонию первого сола", () => {
    const state = createInitialState();
    expect(state.version).toBe(GAME_VERSION);
    expect(state).toMatchObject({ sol: 1, shift: 1, shiftElapsedMs: 0, crewTotal: 6 });
    expect(state.resources).toEqual({ regolith: 120, ice: 40, helium3: 8, energy: 100 });
    expect(state.facilities.map((facility) => facility.id)).toEqual([
      "command",
      "habitat",
      "life-support",
      "solar",
      "extractor",
    ]);
    expect(state.ships).toHaveLength(1);
    expect(state.aiName).toBeNull();
    expect(state.contactStatus).toBe("unknown");
    expect(state.readiness).toEqual({
      cooperation: 0,
      responsibility: 0,
      wisdom: 0,
      humanity: 0,
    });
    expect(state.aiMessages).toHaveLength(1);
  });

  it("константы времени согласованы между собой", () => {
    expect(SHIFT_DURATION_MS).toBe(5 * 60 * 1000);
    expect(SHIFTS_PER_SOL).toBe(3);
    expect(ENERGY_CAP).toBe(400);
    expect(OFFLINE_CATCHUP_CAP_MS).toBe(72 * 60 * 60 * 1000);
    expect(SAVE_COMPATIBLE_VERSION).toBeLessThanOrEqual(GAME_VERSION);
  });
});

describe("миграция сохранений", () => {
  it("переносит старый сейв без потери прогресса", () => {
    const raw = legacySave();
    const state = migrateLoadedState(raw);

    expect(state.version).toBe(GAME_VERSION);
    expect(state).toMatchObject({ sol: 3, shift: 2, shiftElapsedMs: 12_000, crewTotal: 8 });
    expect(state.resources).toEqual({ regolith: 500, ice: 60, helium3: 10, energy: 90 });
    expect(state.orders).toHaveLength(1);
    expect(state.log).toEqual(raw.log);
    expect(state.selectedTargetId).toBe("lagrange");
  });

  it("добавляет поля ИИ и уровни кораблей", () => {
    const state = migrateLoadedState(legacySave());
    expect(state.aiName).toBeNull();
    expect(state.aiMessages).toHaveLength(1);
    expect(state.resolvedEvents).toEqual([]);
    expect(state.corporationDeal).toBe("none");
    expect(state.contactStatus).toBe("unknown");
    expect(state.readiness).toEqual({
      cooperation: 0,
      responsibility: 0,
      wisdom: 0,
      humanity: 0,
    });
    expect(state.ships[0].upgradeLevel).toBe(1);
  });

  it("корабль в активном ремонте не остаётся свободным", () => {
    const state = migrateLoadedState(legacySave());
    expect(state.ships[0].status).toBe("shipyard");
    expect(state.shipyardOrders[0].operation).toBe("repair");
  });

  it("не изменяет исходный объект сейва", () => {
    const raw = legacySave();
    migrateLoadedState(raw);
    expect(raw.ships![0]).not.toHaveProperty("upgradeLevel");
    expect(raw.version).toBe(4);
  });

  it("заполняет отсутствующие части значениями по умолчанию", () => {
    const state = migrateLoadedState({ version: 5, sol: 9 });
    const initial = createInitialState();
    expect(state.sol).toBe(9);
    expect(state.resources).toEqual(initial.resources);
    expect(state.facilities).toEqual(initial.facilities);
    expect(state.ships).toEqual(initial.ships);
    expect(state.orders).toEqual([]);
    expect(state.missions).toEqual([]);
    expect(state.shipyardOrders).toEqual([]);
    expect(state.readiness).toEqual(initial.readiness);
  });

  it("постройка без operation считается постройкой", () => {
    const raw = legacySave();
    raw.shipyardOrders = [
      {
        id: "build-1",
        shipClass: "tug",
        durationMs: 1,
        remainingMs: 1,
        status: "active",
      },
    ];
    const state = migrateLoadedState(raw);
    expect(state.shipyardOrders[0].operation).toBe("build");
    expect(state.ships[0].status).toBe("docked");
  });

  it("частичные ресурсы и оценки дополняются до полных", () => {
    const state = migrateLoadedState({
      version: 6,
      resources: { regolith: 42 } as GameState["resources"],
      readiness: { wisdom: 3 } as GameState["readiness"],
    });
    expect(state.resources).toEqual({ regolith: 42, ice: 40, helium3: 8, energy: 100 });
    expect(state.readiness).toEqual({
      cooperation: 0,
      responsibility: 0,
      wisdom: 3,
      humanity: 0,
    });
  });

  it("актуальный сейв проходит миграцию без изменений", () => {
    const state = createInitialState();
    state.sol = 12;
    state.aiName = "Нора";
    state.readiness.humanity = 4;
    const restored = migrateLoadedState(JSON.parse(JSON.stringify(state)));
    expect(restored).toEqual(state);
  });
});
