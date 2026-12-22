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
];

export interface SpaceTickSummary {
  shipsBuilt: number;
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
  const durationMs = definition.buildShifts * SHIFT_DURATION_MS;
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
  state.lastReport = "Постройка остановлена. Затраченные ресурсы не возвращаются.";
  addSpaceLog(state, "Постройка на верфи остановлена.", "warn");
  return true;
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
    if (ship.status !== "docked" || ship.condition <= 0) return false;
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
  const durationMs = target.durationShifts * SHIFT_DURATION_MS;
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
    missionsCompleted: 0,
    produced: {},
  };
  if (deltaMs <= 0) return summary;

  for (const order of state.shipyardOrders) {
    if (order.status !== "active" || state.resources.energy <= 0) continue;
    order.remainingMs = Math.max(0, order.remainingMs - deltaMs);
    if (order.remainingMs > 0) continue;
    const definition = SHIP_CLASSES[order.shipClass];
    const ship: Ship = {
      id: `ship-${Date.now()}-${state.ships.length + 1}`,
      name: `HOR-${String(state.ships.length + 1).padStart(2, "0")}`,
      class: order.shipClass,
      status: "docked",
      condition: 100,
    };
    state.ships.push(ship);
    order.status = "done";
    summary.shipsBuilt += 1;
    if (!quiet) {
      addSpaceLog(state, `Верфь: ${definition.name} ${ship.name} готов к выходу.`, "good");
      state.lastReport = `Постройка завершена: ${ship.name} (${definition.name}).`;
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

    for (const [resource, amount] of costEntries(target.reward)) {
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
    ship.condition = clampCondition(ship.condition - target.conditionLoss);
    mission.status = "done";
    summary.missionsCompleted += 1;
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
