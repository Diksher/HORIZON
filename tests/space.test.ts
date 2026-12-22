import { describe, expect, it } from "vitest";
import {
  SHIFT_DURATION_MS,
  createInitialState,
  type GameState,
  type Ship,
} from "../src/state/store";
import { startOrder } from "../src/state/simulation";
import {
  SHIP_CLASSES,
  SPACE_TARGETS,
  canLaunchMission,
  canRepairShip,
  canStartShipyardOrder,
  canUpgradeShip,
  cancelMission,
  cancelShipyardOrder,
  getActiveMissions,
  getActiveShipyardOrders,
  getAvailableCrewForSpace,
  getMissionCrew,
  getMissionProgress,
  getRepairQuote,
  getShip,
  getShipClassDefinition,
  getShipUpgradeLevel,
  getShipyardOrderProgress,
  getSpaceTarget,
  getUpgradeQuote,
  launchMission,
  repairShip,
  startShipyardOrder,
  tickSpace,
  upgradeShip,
} from "../src/state/space";

const SHIFT = SHIFT_DURATION_MS;

function richState(): GameState {
  const state = createInitialState();
  state.resources = { regolith: 500, ice: 200, helium3: 50, energy: 400 };
  return state;
}

function addShip(state: GameState, ship: Partial<Ship> & { id: string }): Ship {
  const full: Ship = {
    name: ship.id,
    class: "survey",
    status: "docked",
    condition: 100,
    upgradeLevel: 1,
    ...ship,
  };
  state.ships.push(full);
  return full;
}

describe("орбитальная верфь", () => {
  it("строит корабль в реальном времени", () => {
    const state = richState();
    expect(startShipyardOrder(state, "survey")).toBe(true);
    expect(state.resources).toMatchObject({ regolith: 470, ice: 190, energy: 380 });
    expect(getActiveShipyardOrders(state)).toHaveLength(1);
    expect(canStartShipyardOrder(state, "tug")).toEqual({
      ok: false,
      reason: "Верфь уже строит другой корабль.",
    });

    const summary = tickSpace(state, 4 * SHIFT);

    expect(summary.shipsBuilt).toBe(1);
    expect(state.ships).toHaveLength(2);
    const built = state.ships[1];
    expect(built).toMatchObject({
      name: "HOR-02",
      class: "survey",
      status: "docked",
      condition: 100,
      upgradeLevel: 1,
    });
    expect(getActiveShipyardOrders(state)).toHaveLength(0);
    expect(state.lastReport).toContain("HOR-02");
  });

  it("не строит без ресурсов и не знает чужих классов", () => {
    const state = richState();
    state.resources.ice = 5;
    expect(canStartShipyardOrder(state, "survey")).toEqual({
      ok: false,
      reason: "Не хватает ресурсов для постройки.",
    });
    expect(startShipyardOrder(state, "survey")).toBe(false);
    expect(canStartShipyardOrder(state, "cruiser" as never)).toEqual({
      ok: false,
      reason: "Такого класса корабля нет.",
    });
    expect(getShipClassDefinition("hauler")).toBe(SHIP_CLASSES.hauler);
  });

  it("отмена постройки не возвращает ресурсы", () => {
    const state = richState();
    startShipyardOrder(state, "tug");
    const order = getActiveShipyardOrders(state)[0];
    expect(cancelShipyardOrder(state, order.id)).toBe(true);
    expect(order.status).toBe("cancelled");
    expect(state.resources.regolith).toBe(455);
    expect(cancelShipyardOrder(state, order.id)).toBe(false);
  });

  it("без энергии верфь стоит, миссии продолжаются", () => {
    const state = richState();
    startShipyardOrder(state, "survey");
    launchMission(state, "lunar-orbit");
    state.resources.energy = 0;

    tickSpace(state, SHIFT);

    expect(getActiveShipyardOrders(state)[0].remainingMs).toBe(4 * SHIFT);
    expect(getActiveMissions(state)[0].progressMs).toBe(SHIFT);

    state.resources.energy = 100;
    const summary = tickSpace(state, 4 * SHIFT);
    expect(summary.shipsBuilt).toBe(1);
    expect(summary.missionsCompleted).toBe(1);
  });

  it("ремонт восстанавливает корабль", () => {
    const state = richState();
    const ship = state.ships[0];
    ship.condition = 60;
    expect(getRepairQuote(ship)).toEqual({
      cost: { regolith: 5, energy: 4 },
      shifts: 2,
    });

    expect(repairShip(state, ship.id)).toBe(true);
    expect(ship.status).toBe("shipyard");
    expect(state.resources).toMatchObject({ regolith: 495, energy: 396 });
    // В верфи корабль нельзя отправить в миссию.
    expect(canLaunchMission(state, "lunar-orbit").ok).toBe(false);

    const summary = tickSpace(state, 2 * SHIFT);

    expect(summary.servicesCompleted).toBe(1);
    expect(ship.condition).toBe(100);
    expect(ship.status).toBe("docked");
    expect(canRepairShip(state, ship.id)).toEqual({
      ok: false,
      reason: "Корабль уже в идеальном состоянии.",
      ship,
    });
  });

  it("улучшение повышает уровень до трёх", () => {
    const state = richState();
    const ship = state.ships[0];
    expect(getShipUpgradeLevel(ship)).toBe(1);
    expect(getUpgradeQuote(ship)).toEqual({
      cost: { regolith: 30, ice: 10, energy: 20 },
      shifts: 5,
    });

    expect(upgradeShip(state, ship.id)).toBe(true);
    tickSpace(state, 5 * SHIFT);
    expect(ship.upgradeLevel).toBe(2);
    expect(ship.status).toBe("docked");

    expect(getUpgradeQuote(ship)).toEqual({
      cost: { regolith: 45, ice: 15, energy: 30 },
      shifts: 6,
    });
    expect(upgradeShip(state, ship.id)).toBe(true);
    tickSpace(state, 6 * SHIFT);
    expect(ship.upgradeLevel).toBe(3);

    expect(getUpgradeQuote(ship)).toBeNull();
    expect(canUpgradeShip(state, ship.id)).toEqual({
      ok: false,
      reason: "Максимальный уровень улучшения достигнут.",
      ship,
    });
    expect(upgradeShip(state, ship.id)).toBe(false);
  });

  it("отмена обслуживания возвращает корабль в док", () => {
    const state = richState();
    const ship = state.ships[0];
    ship.condition = 60;
    repairShip(state, ship.id);
    const order = getActiveShipyardOrders(state)[0];
    expect(order.operation).toBe("repair");

    expect(cancelShipyardOrder(state, order.id)).toBe(true);
    expect(ship.status).toBe("docked");
    expect(ship.condition).toBe(60);
    expect(canRepairShip(state, ship.id).ok).toBe(true);
  });

  it("не обслуживает корабль в полёте и при занятой верфи", () => {
    const state = richState();
    const ship = state.ships[0];
    ship.condition = 60;
    launchMission(state, "lunar-orbit");
    expect(canRepairShip(state, ship.id).reason).toBe("Сначала верните корабль на верфь.");
    expect(canUpgradeShip(state, "missing").reason).toBe("Корабль не найден.");

    cancelMission(state, getActiveMissions(state)[0].id);
    startShipyardOrder(state, "tug");
    expect(canRepairShip(state, ship.id).reason).toBe("Верфь уже занята другой операцией.");
  });

  it("прогресс операций считается от 0 до 1", () => {
    const state = richState();
    startShipyardOrder(state, "survey");
    launchMission(state, "lunar-orbit");
    const order = getActiveShipyardOrders(state)[0];
    const mission = getActiveMissions(state)[0];
    expect(getShipyardOrderProgress(order)).toBe(0);
    expect(getMissionProgress(mission)).toBe(0);
    tickSpace(state, SHIFT);
    expect(getShipyardOrderProgress(order)).toBeCloseTo(0.25, 6);
    expect(getMissionProgress(mission)).toBeCloseTo(0.5, 6);
    tickSpace(state, 10 * SHIFT);
    expect(getShipyardOrderProgress(order)).toBe(1);
    expect(getMissionProgress(mission)).toBe(1);
  });
});

describe("космические миссии", () => {
  it("миссия приносит груз, износ и опыт", () => {
    const state = richState();
    const ship = state.ships[0];

    expect(launchMission(state, "lunar-orbit")).toBe(true);
    expect(ship.status).toBe("mission");
    expect(state.resources.energy).toBe(392);
    expect(getMissionCrew(state)).toBe(1);
    expect(getAvailableCrewForSpace(state)).toBe(5);
    expect(state.selectedTargetId).toBe("lunar-orbit");

    const summary = tickSpace(state, 2 * SHIFT);

    expect(summary.missionsCompleted).toBe(1);
    expect(summary.produced).toEqual({ helium3: 2 });
    expect(state.resources.helium3).toBe(52);
    expect(ship.status).toBe("docked");
    expect(ship.condition).toBe(98);
    expect(state.readiness.wisdom).toBe(1);
    expect(state.aiMessages.at(-1)!.text).toContain("Лунная орбита");
    expect(getMissionCrew(state)).toBe(0);
  });

  it("улучшенный корабль приносит больше и изнашивается меньше", () => {
    const state = richState();
    const ship = state.ships[0];
    ship.upgradeLevel = 2;

    launchMission(state, "lunar-orbit");
    const summary = tickSpace(state, 2 * SHIFT);

    // Награда ×1.25 с округлением вверх, износ 2 − 2 = 1 (минимум).
    expect(summary.produced).toEqual({ helium3: 3 });
    expect(ship.condition).toBe(99);
  });

  it("помощь ИИ увеличивает груз, но не больше 15%", () => {
    const state = richState();
    state.readiness = { cooperation: 10, responsibility: 10, wisdom: 0, humanity: 0 };
    launchMission(state, "lunar-orbit");
    const summary = tickSpace(state, 2 * SHIFT);
    // 2 × 1.1 = 2.2 → 3.
    expect(summary.produced).toEqual({ helium3: 3 });
  });

  it("проверяет цель, корабль, экипаж и ресурсы", () => {
    const state = richState();
    expect(canLaunchMission(state, "nowhere")).toEqual({
      ok: false,
      reason: "Цель недоступна.",
    });
    expect(canLaunchMission(state, "deep-relay").reason).toBe("Цель откроется на соле 2.");
    expect(canLaunchMission(state, "asteroid").reason).toBe(
      "Нет свободного корабля, подходящего для миссии."
    );

    state.sol = 3;
    const hauler = addShip(state, { id: "hauler-1", class: "hauler", condition: 50 });
    expect(canLaunchMission(state, "kuiper-belt").reason).toBe(
      "Нет свободного корабля, подходящего для миссии."
    );
    hauler.condition = 60;
    expect(canLaunchMission(state, "kuiper-belt").ok).toBe(true);

    startOrder(state, "maintain", "habitat");
    startOrder(state, "maintain", "extractor");
    startOrder(state, "inspect", "command");
    expect(getAvailableCrewForSpace(state)).toBe(1);
    expect(canLaunchMission(state, "kuiper-belt").reason).toBe("Не хватает свободного экипажа.");

    state.orders = [];
    state.resources.helium3 = 0;
    expect(canLaunchMission(state, "kuiper-belt").reason).toBe("Не хватает ресурсов для миссии.");
    expect(launchMission(state, "kuiper-belt")).toBe(false);
    expect(getActiveMissions(state)).toHaveLength(0);
  });

  it("выбирает самый исправный корабль", () => {
    const state = richState();
    state.ships[0].condition = 60;
    const best = addShip(state, { id: "survey-2", condition: 90 });
    const check = canLaunchMission(state, "lunar-orbit");
    expect(check.ok).toBe(true);
    expect(check.ship).toBe(best);

    launchMission(state, "lunar-orbit", state.ships[0].id);
    expect(state.ships[0].status).toBe("mission");
    expect(best.status).toBe("docked");
    expect(canLaunchMission(state, "lunar-orbit", best.id).ok).toBe(true);
  });

  it("отмена возвращает корабль с небольшим износом", () => {
    const state = richState();
    const ship = state.ships[0];
    launchMission(state, "lunar-orbit");
    const mission = getActiveMissions(state)[0];
    tickSpace(state, SHIFT);

    expect(cancelMission(state, mission.id)).toBe(true);
    expect(mission.status).toBe("cancelled");
    expect(ship.status).toBe("docked");
    expect(ship.condition).toBe(97);
    expect(state.resources.helium3).toBe(50);
    expect(cancelMission(state, mission.id)).toBe(false);
  });

  it("миссия без корабля или цели отменяется без награды", () => {
    const state = richState();
    launchMission(state, "lunar-orbit");
    const mission = getActiveMissions(state)[0];
    state.ships = [];
    const summary = tickSpace(state, 2 * SHIFT);
    expect(summary.missionsCompleted).toBe(0);
    expect(mission.status).toBe("cancelled");
    expect(state.resources.helium3).toBe(50);
  });

  it("цели описаны без противоречий", () => {
    expect(SPACE_TARGETS.map((target) => target.id)).toEqual([
      "lunar-orbit",
      "lagrange",
      "asteroid",
      "deep-relay",
      "kuiper-belt",
      "titan",
      "outer-relay",
    ]);
    for (const target of SPACE_TARGETS) {
      expect(getSpaceTarget(target.id)).toBe(target);
      expect(target.crew).toBeGreaterThan(0);
      expect(target.durationShifts).toBeGreaterThan(0);
      expect(target.allowedShips.length).toBeGreaterThan(0);
      expect(Object.keys(target.reward).length).toBeGreaterThan(0);
    }
    expect(getSpaceTarget("missing")).toBeUndefined();
    expect(getShip(createInitialState(), "missing")).toBeUndefined();
  });

  it("история верфи и миссий обрезается", () => {
    const state = richState();
    for (let i = 0; i < 100; i += 1) {
      state.missions.push({
        id: `done-${i}`,
        shipId: state.ships[0].id,
        targetId: "lunar-orbit",
        title: "Лунная орбита",
        crew: 1,
        durationMs: SHIFT,
        remainingMs: 0,
        progressMs: SHIFT,
        status: "done",
      });
      state.shipyardOrders.push({
        id: `built-${i}`,
        shipClass: "survey",
        durationMs: SHIFT,
        remainingMs: 0,
        status: "done",
      });
    }
    launchMission(state, "lunar-orbit");
    startShipyardOrder(state, "survey");

    tickSpace(state, 1000);

    expect(state.missions.length).toBeLessThanOrEqual(31);
    expect(state.shipyardOrders.length).toBeLessThanOrEqual(21);
    expect(getActiveMissions(state)).toHaveLength(1);
    expect(getActiveShipyardOrders(state)).toHaveLength(1);
  });
});
