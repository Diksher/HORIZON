import {
  ENERGY_CAP,
  SHIFTS_PER_SOL,
  SHIFT_MS,
  type Facility,
  type FacilityKind,
  type GameState,
  type LogEntry,
  type OrderKind,
  type Resources,
  type WorkOrder,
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

// Работы идут в реальном времени: экипаж назначается один раз, дальше смены
// сменяют друг друга сами, в том числе пока игра закрыта.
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
    description: "Восстановить узлы и снизить износ.",
    facilityKinds: ["command", "habitat", "lifeSupport", "solar", "extractor"],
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
    shifts: 3,
    cost: { energy: 8 },
  },
  {
    kind: "extractIce",
    title: "Добыча льда",
    description: "Получить воду и лёд для жизнеобеспечения.",
    facilityKinds: ["extractor"],
    crew: 2,
    shifts: 3,
    cost: { energy: 6 },
  },
  {
    kind: "generatePower",
    title: "Выработка энергии",
    description: "Развернуть резервные панели и пополнить запас.",
    facilityKinds: ["solar"],
    crew: 1,
    shifts: 1,
    cost: {},
  },
];

/** Итоги одного шага симуляции (одной прошедшей смены). */
export interface ShiftDelta {
  completed: number;
  gained: Resources;
  deficit: boolean;
}

/** Суммарный итог досчёта прошедшего времени. */
export interface SyncResult {
  shifts: number;
  completed: number;
  gained: Resources;
  deficitShifts: number;
}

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
  return state.facilities
    .filter((facility) => facility.condition > 20)
    .reduce((sum, facility) => sum + facility.powerDraw, 0);
}

export function getPowerOutput(state: GameState): number {
  return state.facilities
    .filter((facility) => facility.condition > 20)
    .reduce((sum, facility) => sum + (facility.powerOutput ?? 0), 0);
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
  if (state.log.length > 60) state.log.splice(0, state.log.length - 60);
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

function completeOrder(state: GameState, order: WorkOrder, gained: Resources): void {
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
      state.resources.regolith += 30;
      gained.regolith += 30;
      facility.condition = clampCondition(facility.condition - 2);
      addLog(state, `${facility.name}: заготовлено 30 реголита.`, "good");
      break;
    case "extractIce":
      state.resources.ice += 20;
      gained.ice += 20;
      facility.condition = clampCondition(facility.condition - 2);
      addLog(state, `${facility.name}: добыто 20 льда.`, "good");
      break;
    case "generatePower":
      state.resources.energy = Math.min(ENERGY_CAP, state.resources.energy + 18);
      gained.energy += 18;
      facility.condition = clampCondition(facility.condition - 1);
      addLog(state, `${facility.name}: запас энергии пополнен на 18.`, "good");
      break;
  }
  order.status = "done";
}

function updateStatuses(state: GameState, deficit: boolean): void {
  for (const facility of state.facilities) {
    if (facility.condition <= 20) {
      facility.status = "offline";
    } else if (facility.condition < 80 || (deficit && facility.powerDraw > 0)) {
      facility.status = "attention";
    } else {
      facility.status = "nominal";
    }
  }
}

/**
 * Проводит ровно одну смену: энергобаланс, износ, продвижение работ.
 * Вызывается из досчёта времени, а не из кнопки.
 */
export function advanceOneShift(state: GameState): ShiftDelta {
  const gained: Resources = { regolith: 0, ice: 0, helium3: 0, energy: 0 };
  let completed = 0;

  // 1. Энергобаланс: смена сначала вырабатывает, потом тратит.
  const output = getPowerOutput(state);
  const draw = getPowerDraw(state);
  const available = state.resources.energy + output;
  const deficit = available < draw;
  state.resources.energy = Math.max(0, Math.min(ENERGY_CAP, available - draw));

  // 2. Работы продвигаются на смену; завершённые приносят результат.
  for (const order of getActiveOrders(state)) {
    order.shiftsLeft -= 1;
    if (order.shiftsLeft <= 0) {
      completeOrder(state, order, gained);
      completed += 1;
    }
  }

  // 3. Износ идёт только вместе с ходом времени и неспешен: за сутки
  // отсутствия техника теряет около шести процентов ресурса.
  for (const facility of state.facilities) {
    let wear = 0.02;
    if (facility.condition <= 20) wear = 0.01;
    else if (deficit && facility.powerDraw > 0) wear = 0.5;
    facility.condition = clampCondition(facility.condition - wear);
  }
  updateStatuses(state, deficit);

  const shiftLabel = `Сол ${state.sol}, смена ${state.shift}`;
  if (deficit) {
    addLog(state, `${shiftLabel}: энергодефицит, оборудование изнашивается быстрее.`, "warn");
    state.lastReport = `${shiftLabel}: не хватает энергии. Назначьте выработку на солнечной ферме.`;
  } else if (completed > 0) {
    state.lastReport = `${shiftLabel}: завершено работ: ${completed}.`;
  }

  // 4. Календарь.
  state.shift += 1;
  if (state.shift > SHIFTS_PER_SOL) {
    state.shift = 1;
    state.sol += 1;
  }

  return { completed, gained, deficit };
}

const MAX_CATCHUP_SHIFTS = 4000; // ~14 суток отсутствия

/**
 * Досчитывает все смены, прошедшие с shiftAnchorMs до момента now.
 * Даёт накопление ресурсов по завершённым заданиям и пока игрок в игре,
 * и пока он отсутствует.
 */
export function syncSimulation(state: GameState, now = Date.now()): SyncResult {
  const result: SyncResult = {
    shifts: 0,
    completed: 0,
    gained: { regolith: 0, ice: 0, helium3: 0, energy: 0 },
    deficitShifts: 0,
  };

  if (!Number.isFinite(state.shiftAnchorMs)) state.shiftAnchorMs = now;
  // Часы могли откатиться назад — просто выравниваем якорь.
  if (now < state.shiftAnchorMs) state.shiftAnchorMs = now;

  while (now - state.shiftAnchorMs >= SHIFT_MS && result.shifts < MAX_CATCHUP_SHIFTS) {
    state.shiftAnchorMs += SHIFT_MS;
    const delta = advanceOneShift(state);
    result.shifts += 1;
    result.completed += delta.completed;
    result.gained.regolith += delta.gained.regolith;
    result.gained.ice += delta.gained.ice;
    result.gained.helium3 += delta.gained.helium3;
    result.gained.energy += delta.gained.energy;
    if (delta.deficit) result.deficitShifts += 1;
  }

  if (result.shifts >= MAX_CATCHUP_SHIFTS) {
    state.shiftAnchorMs = now;
  }
  return result;
}

/** Доля текущей смены (0..1) и миллисекунды до следующей. */
export function getShiftProgress(
  state: GameState,
  now = Date.now()
): { fraction: number; remainingMs: number } {
  const elapsed = Math.max(0, Math.min(SHIFT_MS, now - state.shiftAnchorMs));
  return { fraction: elapsed / SHIFT_MS, remainingMs: SHIFT_MS - elapsed };
}
