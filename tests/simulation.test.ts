import { describe, expect, it, vi } from "vitest";
import {
  ENERGY_CAP,
  OFFLINE_CATCHUP_CAP_MS,
  SHIFT_DURATION_MS,
  createInitialState,
  type GameState,
} from "../src/state/store";
import {
  canStartOrder,
  cancelOrder,
  catchUpOffline,
  formatDuration,
  getActiveOrders,
  getAvailableCrew,
  getFacility,
  getOrderRemainingMs,
  getShiftRemainingMs,
  getTemplate,
  startOrder,
  tick,
} from "../src/state/simulation";

const SHIFT = SHIFT_DURATION_MS;
const HOUR = 60 * 60 * 1000;

function richState(energy = 200): GameState {
  const state = createInitialState();
  state.resources = { regolith: 120, ice: 40, helium3: 8, energy };
  return state;
}

function tickInSteps(state: GameState, totalMs: number, stepMs: number): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(stepMs, remaining);
    tick(state, step);
    remaining -= step;
  }
}

describe("производство в реальном времени", () => {
  it("ресурсы накапливаются сами, без кликов", () => {
    const state = richState();
    expect(startOrder(state, "extractRegolith", "extractor", { repeat: true })).toBe(true);
    expect(startOrder(state, "generatePower", "solar", { repeat: true })).toBe(true);

    const summary = tick(state, HOUR);

    // 12 смен: добыча 12/смена, генерация 28/смена, расход базы 10/смена,
    // цикл добычи стоит 8 энергии при старте и каждые две смены.
    expect(state.resources.regolith).toBeCloseTo(120 + 12 * 12, 6);
    expect(state.resources.ice).toBe(40);
    expect(state.resources.energy).toBeCloseTo(200 - 8 - 120 - 48 + 336, 6);
    expect(summary.shiftsCompleted).toBe(12);
    expect(summary.ordersCompleted).toBe(6 + 12);
    expect(summary.renewed).toBe(6 + 12);
    expect(state.sol).toBe(5);
    expect(state.shift).toBe(1);
  });

  it("без назначенных работ ничего не производится", () => {
    const state = richState();
    const summary = tick(state, SHIFT);
    expect(summary.produced).toEqual({});
    expect(state.resources.regolith).toBe(120);
    // Энергия тратится на модули базы: 10 за смену.
    expect(state.resources.energy).toBeCloseTo(190, 6);
  });

  it("дробный шаг даёт непрерывную выдачу продукта", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor");
    tick(state, SHIFT / 4);
    expect(state.resources.regolith).toBeCloseTo(120 + 3, 6);
    expect(getActiveOrders(state)[0].progressMs).toBeCloseTo(SHIFT / 4, 6);
  });
});

describe("эквивалентность реального времени и офлайн-догона", () => {
  it("цикл, начатый посреди смены, даёт одинаковый итог", () => {
    const offline = richState();
    const realtime = richState();
    // Сдвигаем фазу смены, чтобы работы начинались не на границе шага.
    tick(offline, 1234);
    tick(realtime, 1234);
    for (const state of [offline, realtime]) {
      startOrder(state, "extractRegolith", "extractor", { repeat: true });
      startOrder(state, "generatePower", "solar", { repeat: true });
      startOrder(state, "inspect", "command");
    }

    tick(offline, HOUR);
    tickInSteps(realtime, HOUR, 1000);

    expect(offline.resources.regolith).toBeCloseTo(realtime.resources.regolith, 6);
    expect(offline.resources.energy).toBeCloseTo(realtime.resources.energy, 6);
    expect(offline.sol).toBe(realtime.sol);
    expect(offline.shift).toBe(realtime.shift);
    expect(offline.shiftElapsedMs).toBeCloseTo(realtime.shiftElapsedMs, 6);
    expect(offline.orders.length).toBe(realtime.orders.length);
    for (const facility of offline.facilities) {
      const twin = getFacility(realtime, facility.id)!;
      expect(facility.condition).toBeCloseTo(twin.condition, 6);
    }
    // Ни один час работы не должен потеряться на стыке циклов.
    expect(realtime.resources.regolith).toBeCloseTo(120 + 12 * 12, 6);
  });

  it("разные размеры шага на одной временной шкале дают один результат", () => {
    let seed = 2081;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const coarse = richState(ENERGY_CAP);
    const fine = richState(ENERGY_CAP);
    const timeline: { delay: number; run: (state: GameState) => void }[] = [];
    for (let i = 0; i < 60; i += 1) {
      const delay = 500 + Math.floor(random() * 90_000);
      const roll = random();
      if (roll < 0.35) {
        timeline.push({
          delay,
          run: (state) => startOrder(state, "extractRegolith", "extractor", { repeat: true }),
        });
      } else if (roll < 0.6) {
        timeline.push({
          delay,
          run: (state) => startOrder(state, "generatePower", "solar", { repeat: true }),
        });
      } else if (roll < 0.75) {
        timeline.push({
          delay,
          run: (state) => startOrder(state, "maintain", "habitat", { repeat: true }),
        });
      } else if (roll < 0.85) {
        timeline.push({
          delay,
          run: (state) => startOrder(state, "inspect", "command", { repeat: true }),
        });
      } else {
        timeline.push({ delay, run: () => undefined });
      }
    }

    for (const step of timeline) {
      tick(coarse, step.delay);
      tickInSteps(fine, step.delay, 1 + Math.floor(random() * 4000));
      step.run(coarse);
      step.run(fine);
    }

    expect(coarse.resources.regolith).toBeCloseTo(fine.resources.regolith, 6);
    expect(coarse.resources.energy).toBeCloseTo(fine.resources.energy, 6);
    expect(coarse.readiness).toEqual(fine.readiness);
    expect(coarse.sol).toBe(fine.sol);
    expect(coarse.shift).toBe(fine.shift);
    expect(getActiveOrders(coarse).length).toBe(getActiveOrders(fine).length);
  });

  it("энергодефицит: офлайн-итог близок к реальному времени", () => {
    // Энергии хватает на первую смену добычи; дальше база уходит в дефицит,
    // а солнечная ферма постепенно выводит её обратно.
    const offline = richState(12);
    const realtime = richState(12);
    for (const state of [offline, realtime]) {
      startOrder(state, "extractRegolith", "extractor", { repeat: true });
      startOrder(state, "generatePower", "solar", { repeat: true });
    }

    tick(offline, HOUR);
    tickInSteps(realtime, HOUR, 1000);

    expect(realtime.resources.regolith).toBeGreaterThan(260);
    // Расхождение возможно только на границе энергодефицита (не больше шага).
    expect(Math.abs(offline.resources.regolith - realtime.resources.regolith)).toBeLessThan(1);
    expect(Math.abs(offline.resources.energy - realtime.resources.energy)).toBeLessThan(1);
  });
});

describe("офлайн-догон", () => {
  it("после часа отсутствия колония отчитывается о сделанном", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor", { repeat: true });
    const now = 1_800_000_000_000;
    state.lastSeenAt = now - HOUR;

    const summary = catchUpOffline(state, now);

    expect(summary).not.toBeNull();
    expect(summary!.shiftsCompleted).toBe(12);
    expect(summary!.ordersCompleted).toBe(6);
    expect(state.lastSeenAt).toBe(now);
    expect(state.lastReport).toContain("автономно");
    expect(state.log.at(-1)!.text).toContain("Пока вас не было");
    expect(state.resources.regolith).toBeCloseTo(120 + 144, 6);
    // Повторный вызов без отсутствия ничего не делает.
    expect(catchUpOffline(state, now + 500)).toBeNull();
  });

  it("короткое отсутствие и битые метки времени игнорируются", () => {
    const state = richState();
    const now = 1_800_000_000_000;
    state.lastSeenAt = now - 500;
    expect(catchUpOffline(state, now)).toBeNull();

    state.lastSeenAt = Number.NaN;
    expect(catchUpOffline(state, now)).toBeNull();
    expect(state.lastSeenAt).toBe(now);

    expect(catchUpOffline(state, Number.NaN)).toBeNull();
  });

  it("догон ограничен 72 часами", () => {
    const state = richState(ENERGY_CAP);
    startOrder(state, "generatePower", "solar", { repeat: true });
    const summary = tick(state, OFFLINE_CATCHUP_CAP_MS * 10);
    expect(summary.shiftsCompleted).toBe(864);
    expect(state.sol).toBe(1 + 288);
  });

  it("повреждённая фаза смены не зацикливает симуляцию", () => {
    for (const broken of [Number.NaN, -5, SHIFT, Number.POSITIVE_INFINITY]) {
      const state = richState();
      state.shiftElapsedMs = broken;
      const summary = tick(state, 2 * SHIFT);
      expect(summary.shiftsCompleted).toBe(2);
      expect(Number.isFinite(state.shiftElapsedMs)).toBe(true);
      expect(state.shiftElapsedMs).toBeGreaterThanOrEqual(0);
      expect(state.shiftElapsedMs).toBeLessThan(SHIFT);
    }
  });

  it("повреждённый прогресс работы не ломает тик", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor");
    const order = getActiveOrders(state)[0];
    order.progressMs = Number.NaN;
    order.shiftsLeft = Number.NaN;
    expect(() => tick(state, SHIFT)).not.toThrow();
    expect(Number.isFinite(order.progressMs)).toBe(true);
  });

  it("некорректная длительность — пустой тик", () => {
    const state = richState();
    const before = JSON.stringify(state);
    for (const delta of [Number.NaN, -100, 0]) {
      const summary = tick(state, delta);
      expect(summary.shiftsCompleted).toBe(0);
    }
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("назначение работ", () => {
  it("учитывает экипаж, ресурсы и занятость модуля", () => {
    const state = richState();
    expect(getAvailableCrew(state)).toBe(6);

    expect(startOrder(state, "extractRegolith", "extractor")).toBe(true);
    expect(getAvailableCrew(state)).toBe(4);
    expect(canStartOrder(state, "extractIce", "extractor")).toEqual({
      ok: false,
      reason: "На этом модуле уже выполняется работа.",
    });

    expect(startOrder(state, "maintain", "habitat")).toBe(true);
    expect(startOrder(state, "inspect", "command")).toBe(true);
    expect(startOrder(state, "inspect", "life-support")).toBe(true);
    expect(getAvailableCrew(state)).toBe(0);
    expect(canStartOrder(state, "generatePower", "solar")).toEqual({
      ok: false,
      reason: "Не хватает свободного экипажа.",
    });

    const poor = richState();
    poor.resources.energy = 2;
    expect(canStartOrder(poor, "extractRegolith", "extractor")).toEqual({
      ok: false,
      reason: "Не хватает ресурса: энергия.",
    });
    expect(startOrder(poor, "extractRegolith", "extractor")).toBe(false);
    expect(poor.orders).toHaveLength(0);

    expect(canStartOrder(state, "extractRegolith", "solar")).toEqual({
      ok: false,
      reason: "Модуль не поддерживает эту работу.",
    });
    expect(canStartOrder(state, "extractRegolith", "missing")).toEqual({
      ok: false,
      reason: "Такой работы нет.",
    });
  });

  it("отмена освобождает экипаж и сохраняет добытое", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor");
    tick(state, SHIFT);
    const order = getActiveOrders(state)[0];
    expect(state.resources.regolith).toBeCloseTo(132, 6);

    expect(cancelOrder(state, order.id)).toBe(true);
    expect(getActiveOrders(state)).toHaveLength(0);
    expect(getAvailableCrew(state)).toBe(6);
    expect(state.resources.regolith).toBeCloseTo(132, 6);
    expect(cancelOrder(state, order.id)).toBe(false);
  });

  it("разовая работа завершается и освобождает экипаж", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor");
    const summary = tick(state, 2 * SHIFT);
    expect(summary.ordersCompleted).toBe(1);
    expect(summary.renewed).toBe(0);
    expect(getActiveOrders(state)).toHaveLength(0);
    expect(getAvailableCrew(state)).toBe(6);
    expect(state.resources.regolith).toBeCloseTo(144, 6);
    expect(state.lastReport).toContain("Завершено работ: 1");
  });

  it("цикл останавливается, когда ресурсы закончились", () => {
    const state = richState();
    state.resources.regolith = 6;
    expect(startOrder(state, "maintain", "habitat", { repeat: true })).toBe(true);
    expect(state.resources.regolith).toBe(0);

    const summary = tick(state, 2 * SHIFT);

    expect(summary.ordersCompleted).toBe(1);
    expect(summary.renewed).toBe(0);
    expect(getActiveOrders(state)).toHaveLength(0);
    expect(state.log.at(-1)!.text).toContain("Цикл «Провести ТО» остановлен");
    expect(state.log.at(-1)!.tone).toBe("warn");
  });

  it("ТО и осмотр повышают состояние модуля", () => {
    const state = richState();
    // Износ энергозависимых модулей — 0.12 за смену.
    const extractor = getFacility(state, "extractor")!;
    const before = extractor.condition;
    startOrder(state, "maintain", "extractor");
    tick(state, 2 * SHIFT);
    expect(extractor.condition).toBeCloseTo(before + 24 - 2 * 0.12, 6);
    expect(state.readiness.responsibility).toBe(2);

    const command = getFacility(state, "command")!;
    const commandBefore = command.condition;
    startOrder(state, "inspect", "command");
    tick(state, SHIFT);
    expect(command.condition).toBeCloseTo(commandBefore + 3 - 0.12, 6);
    expect(state.readiness.responsibility).toBe(3);
  });

  it("отключённый модуль восстанавливается осмотром", () => {
    const state = richState();
    const extractor = getFacility(state, "extractor")!;
    extractor.condition = 20.01;
    startOrder(state, "extractRegolith", "extractor");

    tick(state, 2 * SHIFT);

    expect(extractor.status).toBe("offline");
    // Работа встала, не успев завершить первую смену.
    const stalled = getActiveOrders(state)[0];
    expect(stalled.shiftsLeft).toBe(2);
    expect(stalled.produced).toBeGreaterThan(0);
    expect(stalled.produced).toBeLessThan(12);
    expect(state.resources.regolith).toBeCloseTo(120 + stalled.produced, 6);

    cancelOrder(state, stalled.id);
    expect(canStartOrder(state, "extractRegolith", "extractor")).toEqual({
      ok: false,
      reason: "Модуль отключён — сначала осмотр.",
    });
    expect(startOrder(state, "inspect", "extractor")).toBe(true);
    tick(state, SHIFT);

    expect(extractor.status).toBe("attention");
    expect(canStartOrder(state, "extractRegolith", "extractor").ok).toBe(true);
  });

  it("при нулевой энергии работы стоят", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor");
    state.resources.energy = 0;

    const summary = tick(state, SHIFT);

    expect(state.resources.regolith).toBe(120);
    expect(getActiveOrders(state)[0].progressMs).toBe(0);
    expect(state.resources.energy).toBe(0);
    expect(summary.brownoutShifts).toBe(1);
    expect(state.log.at(-1)!.text).toContain("энергодефицит");
  });

  it("солнечная ферма выводит базу из энергодефицита", () => {
    const state = richState();
    startOrder(state, "extractRegolith", "extractor");
    startOrder(state, "generatePower", "solar");
    state.resources.energy = 0;

    tick(state, SHIFT);

    // Ферма даёт 28 за смену при расходе 10: добыча возобновляется почти сразу,
    // а накопитель за смену выходит в плюс.
    expect(state.resources.energy).toBeGreaterThan(15);
    expect(state.resources.energy).toBeLessThan(28);
    expect(state.resources.regolith).toBeGreaterThan(120 + 9);
    expect(getActiveOrders(state)[0].produced).toBeGreaterThan(9);
  });

  it("энергия не превышает предел накопителя", () => {
    const state = richState(ENERGY_CAP - 5);
    startOrder(state, "generatePower", "solar");
    tick(state, SHIFT);
    expect(state.resources.energy).toBe(ENERGY_CAP);
  });

  it("идентификаторы работ не повторяются при быстрых назначениях", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const state = richState();
    startOrder(state, "inspect", "command");
    startOrder(state, "inspect", "habitat");
    const first = state.orders[0];
    cancelOrder(state, first.id);
    startOrder(state, "inspect", "life-support");

    const ids = getActiveOrders(state).map((order) => order.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("долгая автономная работа не раздувает историю", () => {
    const state = richState(ENERGY_CAP);
    startOrder(state, "generatePower", "solar", { repeat: true });
    tick(state, 24 * HOUR);
    expect(state.orders.filter((order) => order.status === "done").length).toBeLessThanOrEqual(40);
    expect(state.log.length).toBeLessThanOrEqual(40);
    expect(state.orders.length).toBeLessThanOrEqual(41);
  });
});

describe("вспомогательные расчёты", () => {
  it("время до конца смены и работы", () => {
    const state = richState();
    expect(getShiftRemainingMs(state)).toBe(SHIFT);
    startOrder(state, "extractRegolith", "extractor");
    const order = getActiveOrders(state)[0];
    expect(getOrderRemainingMs(order)).toBe(2 * SHIFT);
    tick(state, SHIFT / 2);
    expect(getShiftRemainingMs(state)).toBe(SHIFT / 2);
    expect(getOrderRemainingMs(order)).toBe(2 * SHIFT - SHIFT / 2);
  });

  it("форматирование длительности", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(-50)).toBe("00:00");
    expect(formatDuration(65_000)).toBe("01:05");
    expect(formatDuration(3_665_000)).toBe("1:01:05");
  });

  it("шаблоны работ согласованы с модулями", () => {
    const state = richState();
    expect(getTemplate("extractIce")!.facilityKinds).toEqual(["extractor"]);
    expect(getTemplate("missing" as never)).toBeUndefined();
    expect(canStartOrder(state, "inspect", "solar").ok).toBe(true);
  });
});
