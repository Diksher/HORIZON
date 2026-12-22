import type {
  GameState,
  Mission,
  Readiness,
  Resources,
  Ship,
  ShipClass,
  ShipyardOrder,
} from "./store";
import { ENERGY_CAP, SHIFT_DURATION_MS } from "./store";
import {
  getReadinessModifiers,
  notifyMissionCompleted,
  notifyShipyardCompleted,
} from "./narrative";

export interface ShipClassDefinition {
  name: string;
  description: string;
  cost: Partial<Resources>;
  buildShifts: number;
}

export interface SpaceTarget {
  id: string;
  name: string;
  description: string;
  durationShifts: number;
  crew: number;
  allowedShips: ShipClass[];
  cost: Partial<Resources>;
  reward: Partial<Resources>;
  conditionLoss: number;
  readiness: Partial<Readiness>;
  unlockSol?: number;
  /** Минимальное состояние корабля для рискованной миссии. */
  minCondition?: number;
}

export const SHIP_CLASSES: Record<ShipClass, ShipClassDefinition> = {
  survey: {
    name: "Разведчик",
    description: "Лёгкий корабль для разведки и коротких миссий.",
    cost: { regolith: 30, ice: 10, energy: 20 },
    buildShifts: 4,
  },
  tug: {
    name: "Буксир",
    description: "Переносит грузы и работает у астероидов.",
    cost: { regolith: 45, ice: 15, energy: 30 },
    buildShifts: 6,
  },
  hauler: {
    name: "Грузовой корабль",
    description: "Для дальних миссий и крупного груза.",
    cost: { regolith: 70, ice: 25, energy: 40 },
    buildShifts: 8,
  },
};

export const SPACE_TARGETS: SpaceTarget[] = [
  {
    id: "lunar-orbit",
    name: "Лунная орбита",
    description: "Проверка бортовых систем и первый разведывательный выход.",
    durationShifts: 2,
    crew: 1,
    allowedShips: ["survey", "tug", "hauler"],
    cost: { energy: 8 },
    reward: { helium3: 2 },
    conditionLoss: 2,
    readiness: { wisdom: 1 },
  },
  {
    id: "lagrange",
    name: "Точка Лагранжа L2",
    description: "Разведка околоземного пространства и закладка ретранслятора.",
    durationShifts: 4,
    crew: 2,
    allowedShips: ["survey", "tug"],
    cost: { energy: 14, ice: 4 },
    reward: { helium3: 6, regolith: 12 },
    conditionLoss: 4,
    readiness: { wisdom: 2, cooperation: 1 },
  },
  {
    id: "asteroid",
    name: "Астероид 2081 QX",
    description: "Забор реголита и льда с ближнего астероида.",
    durationShifts: 6,
    crew: 2,
    allowedShips: ["tug", "hauler"],
    cost: { energy: 20, regolith: 10 },
    reward: { regolith: 45, ice: 20 },
    conditionLoss: 7,
    readiness: { responsibility: 2 },
  },
  {
    id: "deep-relay",
    name: "Дальний ретранслятор",
    description: "Первый выход за окололунное пространство. Откроется на втором соле.",
    durationShifts: 8,
    crew: 3,
    allowedShips: ["hauler"],
    cost: { energy: 30, helium3: 4 },
    reward: { helium3: 12, regolith: 30 },
    conditionLoss: 10,
    readiness: { humanity: 2, wisdom: 2 },
    unlockSol: 2,
  },
  {
    id: "kuiper-belt",
    name: "Пояс Койпера",
    description: "Дальний разведывательный выход к ледяным телам внешней системы.",
    durationShifts: 10,
    crew: 3,
    allowedShips: ["hauler"],
    cost: { energy: 35, ice: 10, helium3: 4 },
    reward: { helium3: 18, regolith: 60 },
    conditionLoss: 12,
    readiness: { wisdom: 2, responsibility: 2 },
    unlockSol: 3,
    minCondition: 55,
  },
  {
    id: "titan",
    name: "Титан",
    description: "Исследование атмосферы и поверхности большого спутника.",
    durationShifts: 12,
    crew: 4,
    allowedShips: ["hauler"],
    cost: { energy: 45, ice: 15, helium3: 6 },
    reward: { helium3: 25, ice: 40 },
    conditionLoss: 15,
    readiness: { humanity: 2, wisdom: 3 },
    unlockSol: 4,
    minCondition: 65,
  },
  {
    id: "outer-relay",
    name: "Внешний ретранслятор",
    description: "Дальняя линия связи. Требует подготовленного флота и запаса ресурсов.",
    durationShifts: 14,
    crew: 4,
    allowedShips: ["hauler"],
    cost: { energy: 50, helium3: 8, ice: 20 },
    reward: { helium3: 30, regolith: 80 },
    conditionLoss: 18,
    readiness: { cooperation: 2, humanity: 3, wisdom: 2 },
    unlockSol: 5,
    minCondition: 75,
  },
];

export interface SpaceTickSummary {
  shipsBuilt: number;
  servicesCompleted: number;
  missionsCompleted: number;
  produced: Partial<Record<keyof Resources, number>>;
}

export function getShipClassDefinition(shipClass: ShipClass): ShipClassDefinition {
  return SHIP_CLASSES[shipClass];
}

export function getSpaceTarget(targetId: string): SpaceTarget | undefined {
  return SPACE_TARGETS.find((target) => target.id === targetId);
}

export function getShip(state: GameState, shipId: string): Ship | undefined {
  return state.ships.find((ship) => ship.id === shipId);
}

export function getShipUpgradeLevel(ship: Ship): number {
  return Math.max(1, Math.min(3, Math.floor(ship.upgradeLevel ?? 1)));
}

export interface ShipServiceQuote {
  cost: Partial<Resources>;
  shifts: number;
}

function scaleCost(
  cost: Partial<Resources>,
  multiplier: number
): Partial<Resources> {
  const result: Partial<Resources> = {};
  for (const [resource, amount] of costEntries(cost)) {
    result[resource] = Math.max(1, Math.ceil(amount * multiplier));
  }
  return result;
}

export function getRepairQuote(ship: Ship): ShipServiceQuote {
  const missing = Math.max(0, 100 - ship.condition);
  return {
    cost: {
      regolith: Math.max(1, Math.ceil(missing / 8)),
      energy: Math.max(1, Math.ceil(missing / 10)),
    },
    shifts: Math.max(1, Math.ceil(missing / 20)),
  };
}

export function getUpgradeQuote(ship: Ship): ShipServiceQuote | null {
  const level = getShipUpgradeLevel(ship);
  if (level >= 3) return null;
  const nextLevel = level + 1;
  return {
    cost: scaleCost(SHIP_CLASSES[ship.class].cost, 0.5 * nextLevel),
    shifts: 3 + nextLevel,
  };
}

export function getActiveMissions(state: GameState): Mission[] {
  return state.missions.filter((mission) => mission.status === "active");
}

export function getActiveShipyardOrders(state: GameState): ShipyardOrder[] {
  return state.shipyardOrders.filter((order) => order.status === "active");
}

export function getMissionCrew(state: GameState): number {
  return getActiveMissions(state).reduce((sum, mission) => sum + mission.crew, 0);
}

function getBaseCrew(state: GameState): number {
  return state.orders
    .filter((order) => order.status === "active")
    .reduce((sum, order) => sum + order.crew, 0);
}

export function getAvailableCrewForSpace(state: GameState): number {
  return Math.max(
    0,
    state.crewTotal - getBaseCrew(state) - getMissionCrew(state)
  );
}

export function getShipyardOrderProgress(order: ShipyardOrder): number {
  if (order.durationMs <= 0) return 1;
  return Math.max(0, Math.min(1, 1 - order.remainingMs / order.durationMs));
}

export function getMissionProgress(mission: Mission): number {
  if (mission.durationMs <= 0) return 1;
  return Math.max(0, Math.min(1, mission.progressMs / mission.durationMs));
}

function costEntries(cost: Partial<Resources>): [keyof Resources, number][] {
  return (Object.keys(cost) as (keyof Resources)[])
    .filter((key) => (cost[key] ?? 0) > 0)
    .map((key) => [key, cost[key] ?? 0]);
}

function canPay(state: GameState, cost: Partial<Resources>): boolean {
  return costEntries(cost).every(
    ([resource, amount]) => state.resources[resource] >= amount
  );
}

function payCost(state: GameState, cost: Partial<Resources>): void {
  for (const [resource, amount] of costEntries(cost)) {
    state.resources[resource] = Math.max(0, state.resources[resource] - amount);
  }
}

function addResource(
  state: GameState,
  resource: keyof Resources,
  amount: number
): void {
  const next = state.resources[resource] + amount;
  state.resources[resource] =
    resource === "energy"
      ? Math.min(ENERGY_CAP, Math.max(0, next))
      : Math.max(0, next);
}

function clampCondition(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function addSpaceLog(
  state: GameState,
  text: string,
  tone: "info" | "warn" | "good" = "info"
): void {
  const nextId = state.log.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
  state.log.push({ id: nextId, sol: state.sol, shift: state.shift, text, tone });
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

export function canStartShipyardOrder(
  state: GameState,
  shipClass: ShipClass
): { ok: boolean; reason: string } {
  const definition = SHIP_CLASSES[shipClass];
  if (!definition) return { ok: false, reason: "Такого класса корабля нет." };
  if (getActiveShipyardOrders(state).length > 0) {
    return { ok: false, reason: "Верфь уже строит другой корабль." };
  }
  if (!canPay(state, definition.cost)) {
    return { ok: false, reason: "Не хватает ресурсов для постройки." };
  }
  return { ok: true, reason: "" };
}

export function startShipyardOrder(
  state: GameState,
  shipClass: ShipClass
): boolean {
  const check = canStartShipyardOrder(state, shipClass);
  if (!check.ok) {
    state.lastReport = check.reason;
    addSpaceLog(state, check.reason, "warn");
    return false;
  }
  const definition = SHIP_CLASSES[shipClass];
  payCost(state, definition.cost);
  const modifiers = getReadinessModifiers(state);
  const durationMs = Math.max(
    SHIFT_DURATION_MS,
    Math.round(definition.buildShifts * SHIFT_DURATION_MS * modifiers.shipyardTimeMultiplier)
  );
  state.shipyardOrders.push({
    id: `build-${Date.now()}-${state.shipyardOrders.length + 1}`,
    shipClass,
    durationMs,
    remainingMs: durationMs,
    status: "active",
  });
  state.lastReport = `Верфь начала постройку: ${definition.name}.`;
  addSpaceLog(state, `Верфь: начата постройка «${definition.name}».`, "info");
  return true;
}

export function cancelShipyardOrder(state: GameState, orderId: string): boolean {
  const order = state.shipyardOrders.find(
    (item) => item.id === orderId && item.status === "active"
  );
  if (!order) return false;
  order.status = "cancelled";
  if (order.operation && order.operation !== "build" && order.shipId) {
    const ship = getShip(state, order.shipId);
    if (ship?.status === "shipyard") ship.status = "docked";
  }
  const operationName =
    order.operation === "repair"
      ? "ремонт"
      : order.operation === "upgrade"
        ? "улучшение"
        : "постройка";
  state.lastReport = `Операция «${operationName}» остановлена. Затраченные ресурсы не возвращаются.`;
  addSpaceLog(state, `Операция верфи «${operationName}» остановлена.`, "warn");
  return true;
}

export type ShipServiceOperation = "repair" | "upgrade";

export interface ShipServiceCheck {
  ok: boolean;
  reason: string;
  ship?: Ship;
  quote?: ShipServiceQuote;
}

function checkShipService(
  state: GameState,
  shipId: string,
  operation: ShipServiceOperation
): ShipServiceCheck {
  const ship = getShip(state, shipId);
  if (!ship) return { ok: false, reason: "Корабль не найден." };
  if (ship.status !== "docked") {
    return { ok: false, reason: "Сначала верните корабль на верфь.", ship };
  }
  if (getActiveShipyardOrders(state).length > 0) {
    return { ok: false, reason: "Верфь уже занята другой операцией.", ship };
  }
  if (operation === "repair" && ship.condition >= 100) {
    return { ok: false, reason: "Корабль уже в идеальном состоянии.", ship };
  }
  const quote =
    operation === "repair" ? getRepairQuote(ship) : getUpgradeQuote(ship);
  if (!quote) {
    return { ok: false, reason: "Максимальный уровень улучшения достигнут.", ship };
  }
  if (!canPay(state, quote.cost)) {
    return { ok: false, reason: "Не хватает ресурсов для операции.", ship, quote };
  }
  return { ok: true, reason: "", ship, quote };
}

export function canRepairShip(state: GameState, shipId: string): ShipServiceCheck {
  return checkShipService(state, shipId, "repair");
}

export function canUpgradeShip(state: GameState, shipId: string): ShipServiceCheck {
  return checkShipService(state, shipId, "upgrade");
}

function startShipService(
  state: GameState,
  shipId: string,
  operation: ShipServiceOperation
): boolean {
  const check = checkShipService(state, shipId, operation);
  if (!check.ok || !check.ship || !check.quote) {
    state.lastReport = check.reason;
    addSpaceLog(state, check.reason, "warn");
    return false;
  }
  const { ship, quote } = check;
  payCost(state, quote.cost);
  ship.status = "shipyard";
  const modifiers = getReadinessModifiers(state);
  const durationMs = Math.max(
    SHIFT_DURATION_MS,
    Math.round(quote.shifts * SHIFT_DURATION_MS * modifiers.shipyardTimeMultiplier)
  );
  state.shipyardOrders.push({
    id: `service-${Date.now()}-${state.shipyardOrders.length + 1}`,
    shipClass: ship.class,
    shipId: ship.id,
    operation,
    durationMs,
    remainingMs: durationMs,
    status: "active",
  });
  const operationName = operation === "repair" ? "ремонт" : "улучшение";
  state.lastReport = `Верфь начала операцию «${operationName}» для ${ship.name}.`;
  addSpaceLog(
    state,
    `Верфь: начата операция «${operationName}» для ${ship.name}.`,
    "info"
  );
  return true;
}

export function repairShip(state: GameState, shipId: string): boolean {
  return startShipService(state, shipId, "repair");
}

export function upgradeShip(state: GameState, shipId: string): boolean {
  return startShipService(state, shipId, "upgrade");
}

export interface LaunchCheck {
  ok: boolean;
  reason: string;
  ship?: Ship;
}

export function canLaunchMission(
  state: GameState,
  targetId: string,
  shipId?: string
): LaunchCheck {
  const target = getSpaceTarget(targetId);
  if (!target) return { ok: false, reason: "Цель недоступна." };
  if (target.unlockSol && state.sol < target.unlockSol) {
    return { ok: false, reason: `Цель откроется на соле ${target.unlockSol}.` };
  }

  const candidates = state.ships.filter((ship) => {
    if (ship.status !== "docked") return false;
    if (ship.condition < (target.minCondition ?? 1)) return false;
    if (!target.allowedShips.includes(ship.class)) return false;
    return !shipId || ship.id === shipId;
  });
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: shipId
        ? "Выбранный корабль недоступен или не подходит для этой миссии."
        : "Нет свободного корабля, подходящего для миссии.",
    };
  }
  const ship = [...candidates].sort((a, b) => b.condition - a.condition)[0];
  if (getAvailableCrewForSpace(state) < target.crew) {
    return { ok: false, reason: "Не хватает свободного экипажа.", ship };
  }
  if (!canPay(state, target.cost)) {
    return { ok: false, reason: "Не хватает ресурсов для миссии.", ship };
  }
  return { ok: true, reason: "", ship };
}

export function launchMission(
  state: GameState,
  targetId: string,
  shipId?: string
): boolean {
  const check = canLaunchMission(state, targetId, shipId);
  if (!check.ok || !check.ship) {
    state.lastReport = check.reason;
    addSpaceLog(state, check.reason, "warn");
    return false;
  }
  const target = getSpaceTarget(targetId)!;
  payCost(state, target.cost);
  check.ship.status = "mission";
  const modifiers = getReadinessModifiers(state);
  const durationMs = Math.max(
    SHIFT_DURATION_MS,
    Math.round(target.durationShifts * SHIFT_DURATION_MS * modifiers.missionTimeMultiplier)
  );
  state.missions.push({
    id: `mission-${Date.now()}-${state.missions.length + 1}`,
    shipId: check.ship.id,
    targetId,
    title: target.name,
    crew: target.crew,
    durationMs,
    remainingMs: durationMs,
    progressMs: 0,
    status: "active",
  });
  state.selectedTargetId = targetId;
  state.lastReport = `${check.ship.name}: миссия «${target.name}» запущена.`;
  addSpaceLog(
    state,
    `${check.ship.name}: миссия «${target.name}» запущена.`,
    "info"
  );
  return true;
}

export function cancelMission(state: GameState, missionId: string): boolean {
  const mission = state.missions.find(
    (item) => item.id === missionId && item.status === "active"
  );
  if (!mission) return false;
  mission.status = "cancelled";
  const ship = getShip(state, mission.shipId);
  if (ship) {
    ship.status = "docked";
    ship.condition = clampCondition(ship.condition - 3);
  }
  state.lastReport = `Миссия «${mission.title}» отменена. Корабль вернулся на верфь.`;
  addSpaceLog(state, `Миссия «${mission.title}» отменена.`, "warn");
  return true;
}

function pruneSpaceHistory(state: GameState): void {
  if (state.shipyardOrders.length > 60) {
    state.shipyardOrders = [
      ...getActiveShipyardOrders(state),
      ...state.shipyardOrders
        .filter((order) => order.status !== "active")
        .slice(-20),
    ];
  }
  if (state.missions.length > 80) {
    state.missions = [
      ...getActiveMissions(state),
      ...state.missions.filter((mission) => mission.status !== "active").slice(-30),
    ];
  }
}

/** Продвигает верфь и космические миссии на deltaMs реального времени. */
export function tickSpace(
  state: GameState,
  deltaMs: number,
  quiet = false
): SpaceTickSummary {
  const summary: SpaceTickSummary = {
    shipsBuilt: 0,
    servicesCompleted: 0,
    missionsCompleted: 0,
    produced: {},
  };
  if (deltaMs <= 0) return summary;

  for (const order of state.shipyardOrders) {
    if (order.status !== "active" || state.resources.energy <= 0) continue;
    order.remainingMs = Math.max(0, order.remainingMs - deltaMs);
    if (order.remainingMs > 0) continue;

    const operation = order.operation ?? "build";
    if (operation === "build") {
      const definition = SHIP_CLASSES[order.shipClass];
      const ship: Ship = {
        id: `ship-${Date.now()}-${state.ships.length + 1}`,
        name: `HOR-${String(state.ships.length + 1).padStart(2, "0")}`,
        class: order.shipClass,
        status: "docked",
        condition: 100,
        upgradeLevel: 1,
      };
      state.ships.push(ship);
      order.status = "done";
      summary.shipsBuilt += 1;
      notifyShipyardCompleted(state, definition.name, ship.name);
      if (!quiet) {
        addSpaceLog(state, `Верфь: ${definition.name} ${ship.name} готов к выходу.`, "good");
        state.lastReport = `Постройка завершена: ${ship.name} (${definition.name}).`;
      }
      continue;
    }

    const ship = getShip(state, order.shipId ?? "");
    if (!ship) {
      order.status = "cancelled";
      continue;
    }
    if (operation === "repair") {
      ship.condition = 100;
    } else {
      ship.upgradeLevel = Math.min(3, getShipUpgradeLevel(ship) + 1);
      ship.condition = 100;
    }
    if (ship.status === "shipyard") ship.status = "docked";
    order.status = "done";
    summary.servicesCompleted += 1;
    notifyShipyardCompleted(
      state,
      operation === "repair" ? "Ремонт" : "Улучшение",
      ship.name
    );
    if (!quiet) {
      const operationName = operation === "repair" ? "ремонт" : "улучшение";
      addSpaceLog(state, `Верфь: операция «${operationName}» для ${ship.name} завершена.`, "good");
      state.lastReport = `Операция «${operationName}» для ${ship.name} завершена.`;
    }
  }

  for (const mission of state.missions) {
    if (mission.status !== "active") continue;
    mission.remainingMs = Math.max(0, mission.remainingMs - deltaMs);
    mission.progressMs = Math.min(
      mission.durationMs,
      mission.progressMs + deltaMs
    );
    if (mission.remainingMs > 0) continue;

    const target = getSpaceTarget(mission.targetId);
    const ship = getShip(state, mission.shipId);
    if (!target || !ship) {
      mission.status = "cancelled";
      continue;
    }

    const upgradeLevel = getShipUpgradeLevel(ship);
    const modifiers = getReadinessModifiers(state);
    const rewardMultiplier =
      (1 + (upgradeLevel - 1) * 0.25) * modifiers.rewardMultiplier;
    let heliumTaxed = 0;
    for (const [resource, baseAmount] of costEntries(target.reward)) {
      let amount = Math.ceil(baseAmount * rewardMultiplier);
      if (resource === "helium3" && modifiers.heliumTaxRate > 0) {
        const tax = Math.floor(amount * modifiers.heliumTaxRate);
        if (tax > 0) {
          heliumTaxed += tax;
          amount -= tax;
          state.corporateTributePaid =
            (state.corporateTributePaid ?? 0) + tax;
        }
      }
      addResource(state, resource, amount);
      summary.produced[resource] = (summary.produced[resource] ?? 0) + amount;
    }
    for (const [axis, amount] of Object.entries(target.readiness) as [
      keyof Readiness,
      number,
    ][]) {
      state.readiness[axis] += amount;
    }
    ship.status = "docked";
    const conditionLoss = Math.max(
      1,
      target.conditionLoss - (upgradeLevel - 1) * 2 - modifiers.shipWearReduction
    );
    ship.condition = clampCondition(ship.condition - conditionLoss);
    mission.status = "done";
    summary.missionsCompleted += 1;
    notifyMissionCompleted(state, target.name, ship.name, {
      targetId: target.id,
      shipCondition: ship.condition,
      heliumTaxed,
    });
    if (heliumTaxed > 0 && !quiet) {
      addSpaceLog(
        state,
        `Доля «Авроры»: удержано ${heliumTaxed} He-3 с груза «${target.name}».`,
        "warn"
      );
    }
    if (!quiet) {
      addSpaceLog(
        state,
        `${ship.name}: миссия «${target.name}» завершена, груз доставлен.`,
        "good"
      );
      state.lastReport = `Миссия «${target.name}» завершена. ${ship.name} вернулся на верфь.`;
    }
  }

  pruneSpaceHistory(state);
  return summary;
}
