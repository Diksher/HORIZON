import type {
  Facility,
  FacilityKind,
  GameState,
  LogEntry,
  OrderKind,
  Resources,
  WorkOrder,
} from "./store";

export interface OrderTemplate {
  kind: OrderKind;
  title: string;
  description: string;
  facilityKinds: FacilityKind[];
  crew: number;
  shifts: number;
  cost: Partial<Resources>;
}

// Работы занимают смены и экипаж. Никаких бесплатных начислений во времени.
export const ORDER_TEMPLATES: OrderTemplate[] = [
  {
    kind: "inspect",
    title: "Осмотреть модуль",
    description: "Проверить оборудование и записать состояние.",
    facilityKinds: ["command", "habitat", "lifeSupport", "solar", "extractor"],
    crew: 1,
    shifts: 1,
    cost: { energy: 2 },
  },
  {
    kind: "maintain",
    title: "Провести ТО",
    description: "Восстановить узлы и снизить риск отказа.",
    facilityKinds: ["command", "habitat", "lifeSupport", "extractor"],
    crew: 2,
    shifts: 2,
    cost: { regolith: 6, energy: 3 },
  },
  {
    kind: "extractRegolith",
    title: "Добыча реголита",
    description: "Заготовить материал для строительства.",
    facilityKinds: ["extractor"],
    crew: 2,
    shifts: 2,
    cost: { energy: 8 },
  },
  {
    kind: "extractIce",
    title: "Добыча льда",
    description: "Получить воду и лёд для жизнеобеспечения.",
    facilityKinds: ["extractor"],
    crew: 2,
    shifts: 2,
    cost: { energy: 6 },
  },
  {
    kind: "generatePower",
    title: "Выработка энергии",
    description: "Запустить солнечную ферму и пополнить запас.",
    facilityKinds: ["solar"],
    crew: 1,
    shifts: 1,
    cost: {},
  },
];

export function getFacility(state: GameState, id: string): Facility | undefined {
  return state.facilities.find((facility) => facility.id === id);
}

export function getActiveOrders(state: GameState): WorkOrder[] {
  return state.orders.filter((order) => order.status === "active");
}

export function getAvailableCrew(state: GameState): number {
  return Math.max(
    0,
    state.crewTotal - getActiveOrders(state).reduce((sum, order) => sum + order.crew, 0)
  );
}

export function getPowerDraw(state: GameState): number {
  return state.facilities.reduce((sum, facility) => sum + facility.powerDraw, 0);
}

export function getOrderTemplatesForFacility(
  state: GameState,
  facilityId: string
): OrderTemplate[] {
  const facility = getFacility(state, facilityId);
  if (!facility) return [];
  return ORDER_TEMPLATES.filter((template) =>
    template.facilityKinds.includes(facility.kind)
  );
}

function costEntries(cost: Partial<Resources>): [keyof Resources, number][] {
  return (Object.keys(cost) as (keyof Resources)[])
    .filter((key) => (cost[key] ?? 0) > 0)
    .map((key) => [key, cost[key] ?? 0]);
}

export function canStartOrder(
  state: GameState,
  kind: OrderKind,
  facilityId: string
): { ok: boolean; reason: string } {
  const facility = getFacility(state, facilityId);
  const template = ORDER_TEMPLATES.find((item) => item.kind === kind);
  if (!facility || !template) return { ok: false, reason: "Такой работы нет." };
  if (!template.facilityKinds.includes(facility.kind)) {
    return { ok: false, reason: "Модуль не поддерживает эту работу." };
  }

  if (getActiveOrders(state).some((order) => order.facilityId === facilityId)) {
    return { ok: false, reason: "На этом модуле уже выполняется работа." };
  }
  if (getAvailableCrew(state) < template.crew) {
    return { ok: false, reason: "Не хватает свободного экипажа." };
  }
  const missing = costEntries(template.cost).find(
    ([resource, amount]) => state.resources[resource] < amount
  );
  if (missing) {
    return { ok: false, reason: `Не хватает ресурса: ${missing[0]}.` };
  }
  return { ok: true, reason: "" };
}

function addLog(
  state: GameState,
  text: string,
  tone: LogEntry["tone"] = "info"
): void {
  const nextId = state.log.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
  state.log.push({ id: nextId, sol: state.sol, shift: state.shift, text, tone });
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

function clampCondition(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function payCost(state: GameState, cost: Partial<Resources>): void {
  for (const [resource, amount] of costEntries(cost)) {
    state.resources[resource] = Math.max(0, state.resources[resource] - amount);
  }
}

export function startOrder(
  state: GameState,
  kind: OrderKind,
  facilityId: string
): boolean {
  const check = canStartOrder(state, kind, facilityId);
  if (!check.ok) {
    state.lastReport = check.reason;
    return false;
  }

  const template = ORDER_TEMPLATES.find((item) => item.kind === kind)!;
  const facility = getFacility(state, facilityId)!;
  payCost(state, template.cost);
  const order: WorkOrder = {
    id: `order-${state.sol}-${state.shift}-${state.orders.length + 1}`,
    facilityId,
    kind,
    title: template.title,
    crew: template.crew,
    shiftsTotal: template.shifts,
    shiftsLeft: template.shifts,
    status: "active",
  };
  state.orders.push(order);
  state.lastReport = `${template.title}: экипаж назначен, работа займёт ${template.shifts} смен(ы).`;
  addLog(state, `${facility.name}: назначена работа «${template.title}».`, "info");
  return true;
}

function completeOrder(state: GameState, order: WorkOrder): void {
  const facility = getFacility(state, order.facilityId);
  if (!facility) return;

  switch (order.kind) {
    case "inspect":
      facility.condition = clampCondition(facility.condition + 3);
      state.readiness.responsibility += 1;
      addLog(state, `${facility.name}: осмотр завершён, состояние уточнено.`, "good");
      break;
    case "maintain":
      facility.condition = clampCondition(facility.condition + 24);
      state.readiness.responsibility += 2;
      addLog(state, `${facility.name}: техническое обслуживание завершено.`, "good");
      break;
    case "extractRegolith":
      state.resources.regolith += 24;
      facility.condition = clampCondition(facility.condition - 2);
      addLog(state, `${facility.name}: заготовлено 24 реголита.`, "good");
      break;
    case "extractIce":
      state.resources.ice += 16;
      facility.condition = clampCondition(facility.condition - 2);
      addLog(state, `${facility.name}: добыто 16 льда.`, "good");
      break;
    case "generatePower":
      state.resources.energy += 28;
      facility.condition = clampCondition(facility.condition - 1);
      addLog(state, `${facility.name}: запас энергии пополнен на 28.`, "good");
      break;
  }
  order.status = "done";
}

function updateStatuses(state: GameState): void {
  for (const facility of state.facilities) {
    if (facility.condition <= 20 || (state.resources.energy <= 0 && facility.powerDraw > 0)) {
      facility.status = "offline";
    } else if (facility.condition < 80) {
      facility.status = "attention";
    } else {
      facility.status = "nominal";
    }
  }
}

/**
 * Прокручивает ровно одну смену. Вызывается только из интерфейса игрока:
 * фонового таймера и offline-прогресса здесь нет.
 */
export function advanceShift(state: GameState): void {
  const activeOrders = getActiveOrders(state);
  let completed = 0;

  for (const order of activeOrders) {
    order.shiftsLeft -= 1;
    if (order.shiftsLeft <= 0) {
      completeOrder(state, order);
      completed += 1;
    }
  }

  const powerDraw = getPowerDraw(state);
  state.resources.energy = Math.max(0, state.resources.energy - powerDraw);

  // Естественный износ работает только во время продвижения смены.
  for (const facility of state.facilities) {
    if (facility.powerDraw > 0) {
      const wear = state.resources.energy <= 0 ? 1.5 : 0.2;
      facility.condition = clampCondition(facility.condition - wear);
    }
  }
  updateStatuses(state);

  const shiftLabel = `Сол ${state.sol}, смена ${state.shift}`;
  if (state.resources.energy <= 0) {
    state.lastReport = `${shiftLabel}: энергия истощена. Модули требуют внимания.`;
    addLog(state, `${shiftLabel}: энергодефицит, оборудование изнашивается.`, "warn");
  } else {
    state.lastReport = `${shiftLabel}: смена завершена. ${completed ? `Завершено работ: ${completed}.` : "Назначьте следующую работу."}`;
    addLog(
      state,
      `${shiftLabel}: расход энергии ${powerDraw}. ${completed ? `Завершено работ: ${completed}.` : "Работ нет."}`,
      completed > 0 ? "good" : "info"
    );
  }

  state.shift += 1;
  if (state.shift > 3) {
    state.shift = 1;
    state.sol += 1;
  }
}
