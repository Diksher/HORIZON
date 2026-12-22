import type {
  Facility,
  FacilityKind,
  GameState,
  LogEntry,
  OrderKind,
  Resources,
  WorkOrder,
} from "./store";
import {
  ENERGY_CAP,
  OFFLINE_CATCHUP_CAP_MS,
  SHIFT_DURATION_MS,
  SHIFTS_PER_SOL,
} from "./store";
import { getMissionCrew, tickSpace } from "./space";

export interface OrderTemplate {
  kind: OrderKind;
  title: string;
  description: string;
  facilityKinds: FacilityKind[];
  crew: number;
  shifts: number;
  /** Разовый расход при каждом назначении цикла. */
  cost: Partial<Resources>;
  /** Что работа производит и в каком объёме за одну смену. */
  yield?: { resource: keyof Resources; perShift: number };
}

export const RESOURCE_LABELS: Record<keyof Resources, string> = {
  regolith: "реголит",
  ice: "лёд",
  helium3: "He-3",
  energy: "энергия",
};

// Износ: базовый за смену и ускоренный при энергодефиците.
const WEAR_PER_SHIFT = 0.12;
const WEAR_BROWNOUT_PER_SHIFT = 0.8;

/**
 * Максимальный шаг симуляции. Офлайн-догон идёт теми же короткими шагами,
 * что и реальное время: границы энергодефицита и отказа модулей совпадают
 * с точностью до шага, а не до целой смены.
 */
export const MAX_STEP_MS = 10_000;

// Счётчик идентификаторов: длина списка заказов не гарантирует уникальность
// (отмена или обрезка истории меняют её), а время может совпасть до миллисекунды.
let orderSequence = 0;

// Работы выполняются сами в реальном времени; игрок только назначает их.
export const ORDER_TEMPLATES: OrderTemplate[] = [
  {
    kind: "inspect",
    title: "Осмотреть модуль",
    description: "Проверить оборудование и записать состояние.",
    facilityKinds: ["command", "habitat", "lifeSupport", "solar", "extractor"],
    crew: 1,
    shifts: 1,
    cost: {},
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
    yield: { resource: "regolith", perShift: 12 },
  },
  {
    kind: "extractIce",
    title: "Добыча льда",
    description: "Получить воду и лёд для жизнеобеспечения.",
    facilityKinds: ["extractor"],
    crew: 2,
    shifts: 2,
    cost: { energy: 6 },
    yield: { resource: "ice", perShift: 8 },
  },
  {
    kind: "generatePower",
    title: "Выработка энергии",
    description: "Запустить солнечную ферму и пополнить накопитель.",
    facilityKinds: ["solar"],
    crew: 1,
    shifts: 1,
    cost: {},
    yield: { resource: "energy", perShift: 28 },
  },
];

export function getTemplate(kind: OrderKind): OrderTemplate | undefined {
  return ORDER_TEMPLATES.find((item) => item.kind === kind);
}

export function getFacility(state: GameState, id: string): Facility | undefined {
  return state.facilities.find((facility) => facility.id === id);
}

export function getActiveOrders(state: GameState): WorkOrder[] {
  return state.orders.filter((order) => order.status === "active");
}

export function getAvailableCrew(state: GameState): number {
  const baseCrew = getActiveOrders(state).reduce(
    (sum, order) => sum + order.crew,
    0
  );
  return Math.max(0, state.crewTotal - baseCrew - getMissionCrew(state));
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

/** Сколько миллисекунд осталось до конца текущей смены. */
export function getShiftRemainingMs(state: GameState): number {
  return Math.max(0, SHIFT_DURATION_MS - state.shiftElapsedMs);
}

/** Сколько миллисекунд осталось до завершения работы (без учёта простоев). */
export function getOrderRemainingMs(order: WorkOrder): number {
  return Math.max(
    0,
    (order.shiftsLeft - 1) * SHIFT_DURATION_MS + (SHIFT_DURATION_MS - order.progressMs)
  );
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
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
  const template = getTemplate(kind);
  if (!facility || !template) return { ok: false, reason: "Такой работы нет." };
  if (!template.facilityKinds.includes(facility.kind)) {
    return { ok: false, reason: "Модуль не поддерживает эту работу." };
  }
  if (getActiveOrders(state).some((order) => order.facilityId === facilityId)) {
    return { ok: false, reason: "На этом модуле уже выполняется работа." };
  }
  if (facility.status === "offline" && kind !== "inspect") {
    return { ok: false, reason: "Модуль отключён — сначала осмотр." };
  }
  if (getAvailableCrew(state) < template.crew) {
    return { ok: false, reason: "Не хватает свободного экипажа." };
  }
  const missing = costEntries(template.cost).find(
    ([resource, amount]) => state.resources[resource] < amount
  );
  if (missing) {
    return { ok: false, reason: `Не хватает ресурса: ${RESOURCE_LABELS[missing[0]]}.` };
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

export interface StartOrderOptions {
  repeat?: boolean;
  /** Без записи в журнал (для автономных циклов). */
  quiet?: boolean;
}

export function startOrder(
  state: GameState,
  kind: OrderKind,
  facilityId: string,
  options: StartOrderOptions = {}
): boolean {
  const check = canStartOrder(state, kind, facilityId);
  if (!check.ok) {
    state.lastReport = check.reason;
    if (!options.quiet) addLog(state, check.reason, "warn");
    return false;
  }

  const template = getTemplate(kind)!;
  const facility = getFacility(state, facilityId)!;
  payCost(state, template.cost);
  orderSequence += 1;
  const order: WorkOrder = {
    id: `order-${Date.now()}-${orderSequence}`,
    facilityId,
    kind,
    title: template.title,
    crew: template.crew,
    shiftsTotal: template.shifts,
    shiftsLeft: template.shifts,
    progressMs: 0,
    produced: 0,
    repeat: options.repeat ?? false,
    status: "active",
  };
  state.orders.push(order);
  const cycleNote = order.repeat ? " (цикл)" : "";
  state.lastReport = `${template.title}${cycleNote}: экипаж назначен, ~${formatDuration(template.shifts * SHIFT_DURATION_MS)} до результата.`;
  if (!options.quiet) {
    addLog(state, `${facility.name}: назначена работа «${template.title}»${cycleNote}.`, "info");
  }
  return true;
}

/** Отменяет активную работу: экипаж освобождается, уже добытое остаётся. */
export function cancelOrder(state: GameState, orderId: string): boolean {
  const index = state.orders.findIndex(
    (order) => order.id === orderId && order.status === "active"
  );
  if (index === -1) return false;
  const [order] = state.orders.splice(index, 1);
  const facility = getFacility(state, order.facilityId);
  addLog(
    state,
    `${facility?.name ?? "Модуль"}: работа «${order.title}» отменена, экипаж освобождён.`,
    "warn"
  );
  state.lastReport = `«${order.title}» отменена. Свободный экипаж: ${getAvailableCrew(state)}.`;
  return true;
}

function completeOrder(state: GameState, order: WorkOrder): void {
  const facility = getFacility(state, order.facilityId);
  order.status = "done";
  if (!facility) return;

  switch (order.kind) {
    case "inspect":
      facility.condition = clampCondition(facility.condition + 3);
      state.readiness.responsibility += 1;
      break;
    case "maintain":
      facility.condition = clampCondition(facility.condition + 24);
      state.readiness.responsibility += 2;
      break;
    case "extractRegolith":
    case "extractIce":
      facility.condition = clampCondition(facility.condition - 0.5);
      break;
    case "generatePower":
      facility.condition = clampCondition(facility.condition - 0.25);
      break;
  }
}

function updateStatuses(state: GameState): void {
  for (const facility of state.facilities) {
    if (facility.condition <= 20) {
      facility.status = "offline";
    } else if (facility.condition < 80) {
      facility.status = "attention";
    } else {
      facility.status = "nominal";
    }
  }
}

function addResource(state: GameState, key: keyof Resources, amount: number): void {
  const next = state.resources[key] + amount;
  state.resources[key] =
    key === "energy" ? Math.min(ENERGY_CAP, Math.max(0, next)) : Math.max(0, next);
}

// Длительная автономная игра не должна раздувать сейв историей циклов.
function pruneOrderHistory(state: GameState): void {
  const completed = state.orders.filter((order) => order.status === "done");
  if (completed.length <= 40) return;
  state.orders = [...getActiveOrders(state), ...completed.slice(-40)];
}

/**
 * Продвигает одну работу на stepMs. Работа идёт непрерывно, а если цикл
 * завершился внутри шага — остаток времени сразу переходит новой работе.
 * Иначе офлайн-догон терял бы до целой смены на каждом стыке цикла.
 */
function runOrder(
  state: GameState,
  order: WorkOrder,
  stepMs: number,
  brownout: boolean,
  quiet: boolean,
  summary: TickSummary
): void {
  let current: WorkOrder | undefined = order;
  let timeLeft = stepMs;

  // Защита от нулевых длительностей: не больше нескольких возобновлений за шаг.
  for (let guard = 0; current && timeLeft > 0 && guard < 8; guard += 1) {
    const template = getTemplate(current.kind);
    if (!template) return;
    const facility = getFacility(state, current.facilityId);
    const facilityDown = !facility || facility.status === "offline";
    // Осмотр — единственный способ вернуть отключённый модуль в строй.
    // Без энергии остальные работы стоят; выработка продолжается, пока ферма жива.
    const runs =
      current.kind === "inspect" ||
      (!facilityDown && (!brownout || current.kind === "generatePower"));
    if (!runs) return;

    if (
      !Number.isFinite(current.progressMs) ||
      current.progressMs < 0 ||
      current.progressMs >= SHIFT_DURATION_MS
    ) {
      current.progressMs = 0;
    }
    const part = Math.min(timeLeft, SHIFT_DURATION_MS - current.progressMs);

    // Непрерывная выдача продукта.
    if (template.yield) {
      const totalYield = template.yield.perShift * template.shifts;
      const gain = Math.min(
        template.yield.perShift * (part / SHIFT_DURATION_MS),
        Math.max(0, totalYield - current.produced)
      );
      if (gain > 0) {
        addResource(state, template.yield.resource, gain);
        current.produced += gain;
        summary.produced[template.yield.resource] =
          (summary.produced[template.yield.resource] ?? 0) + gain;
      }
    }

    current.progressMs += part;
    timeLeft -= part;
    // Небольшой допуск на погрешность сложения дробных шагов.
    if (current.progressMs < SHIFT_DURATION_MS - 1e-6) continue;

    current.progressMs = 0;
    current.shiftsLeft -= 1;
    if (current.shiftsLeft > 0) continue;

    completeOrder(state, current);
    summary.ordersCompleted += 1;
    if (!quiet) {
      addLog(
        state,
        `${facility?.name ?? "Модуль"}: «${current.title}» завершена.`,
        "good"
      );
    }
    if (!current.repeat) return;

    const check = canStartOrder(state, current.kind, current.facilityId);
    if (!check.ok) {
      current.repeat = false;
      addLog(state, `Цикл «${current.title}» остановлен: ${check.reason}`, "warn");
      return;
    }
    const ordersBefore = state.orders.length;
    startOrder(state, current.kind, current.facilityId, { repeat: true, quiet });
    summary.renewed += 1;
    current = state.orders[ordersBefore];
  }
}

export interface TickSummary {
  shiftsCompleted: number;
  ordersCompleted: number;
  renewed: number;
  shipsBuilt: number;
  servicesCompleted: number;
  missionsCompleted: number;
  produced: Partial<Record<keyof Resources, number>>;
  brownoutShifts: number;
}

export interface TickOptions {
  /** Автономный прогон: не писать лог на каждую смену, собрать сводку. */
  offline?: boolean;
}

/**
 * Продвигает симуляцию на deltaMs реального времени. Колония работает сама:
 * активные работы непрерывно производят ресурсы, энергия тратится, модули
 * изнашиваются, циклические работы перезапускаются. Вызывается из таймера
 * интерфейса и при возвращении в игру (догон пропущенного времени).
 */
export function tick(
  state: GameState,
  deltaMs: number,
  options: TickOptions = {}
): TickSummary {
  const summary: TickSummary = {
    shiftsCompleted: 0,
    ordersCompleted: 0,
    renewed: 0,
    shipsBuilt: 0,
    servicesCompleted: 0,
    missionsCompleted: 0,
    produced: {},
    brownoutShifts: 0,
  };
  const quiet = options.offline === true;
  let remaining = Math.min(Math.max(0, deltaMs), OFFLINE_CATCHUP_CAP_MS);
  if (Number.isNaN(remaining)) remaining = 0;
  // Защита от повреждённого сейва: иначе step мог бы стать нулевым
  // и зациклить досчёт реального времени.
  if (
    !Number.isFinite(state.shiftElapsedMs) ||
    state.shiftElapsedMs < 0 ||
    state.shiftElapsedMs >= SHIFT_DURATION_MS
  ) {
    state.shiftElapsedMs = 0;
  }

  while (remaining > 0) {
    const step = Math.min(
      remaining,
      SHIFT_DURATION_MS - state.shiftElapsedMs,
      MAX_STEP_MS
    );
    state.shiftElapsedMs += step;
    remaining -= step;

    const fraction = step / SHIFT_DURATION_MS;
    const brownout = state.resources.energy <= 0;

    // Энергия: расход модулей — непрерывно (при дефиците тратить нечего).
    const draw = getPowerDraw(state);
    if (draw > 0 && !brownout) {
      state.resources.energy = Math.max(0, state.resources.energy - draw * fraction);
    }

    for (const order of getActiveOrders(state)) {
      runOrder(state, order, step, brownout, quiet, summary);
    }

    // Верфь и миссии используют то же реальное время и офлайн-догоняние.
    const spaceSummary = tickSpace(state, step, quiet);
    summary.shipsBuilt += spaceSummary.shipsBuilt;
    summary.servicesCompleted += spaceSummary.servicesCompleted;
    summary.missionsCompleted += spaceSummary.missionsCompleted;
    for (const [resource, amount] of Object.entries(spaceSummary.produced) as [
      keyof Resources,
      number,
    ][]) {
      summary.produced[resource] = (summary.produced[resource] ?? 0) + amount;
    }

    // Износ: только у энергозависимых модулей; при дефиците — ускоренный.
    const wearRate = brownout ? WEAR_BROWNOUT_PER_SHIFT : WEAR_PER_SHIFT;
    for (const facility of state.facilities) {
      if (facility.powerDraw > 0) {
        facility.condition = clampCondition(facility.condition - wearRate * fraction);
      }
    }
    updateStatuses(state);

    if (state.shiftElapsedMs >= SHIFT_DURATION_MS) {
      state.shiftElapsedMs -= SHIFT_DURATION_MS;
      summary.shiftsCompleted += 1;
      if (brownout) summary.brownoutShifts += 1;

      const shiftLabel = `Сол ${state.sol}, смена ${state.shift}`;
      if (brownout) {
        addLog(state, `${shiftLabel}: энергодефицит, работы остановлены.`, "warn");
      }

      state.shift += 1;
      if (state.shift > SHIFTS_PER_SOL) {
        state.shift = 1;
        state.sol += 1;
      }
    }
  }

  if (
    summary.ordersCompleted > 0 ||
    summary.shipsBuilt > 0 ||
    summary.servicesCompleted > 0 ||
    summary.missionsCompleted > 0 ||
    summary.shiftsCompleted > 0
  ) {
    state.lastReport = buildReport(state, summary, options);
  }
  pruneOrderHistory(state);
  return summary;
}

function buildReport(
  state: GameState,
  summary: TickSummary,
  options: TickOptions
): string {
  const producedParts = (Object.keys(summary.produced) as (keyof Resources)[])
    .filter((key) => (summary.produced[key] ?? 0) >= 1)
    .map((key) => `+${Math.floor(summary.produced[key]!)} ${RESOURCE_LABELS[key]}`);
  const producedText = producedParts.length ? " (" + producedParts.join(", ") + ")" : "";
  const spaceParts = [
    summary.shipsBuilt > 0 ? `кораблей построено: ${summary.shipsBuilt}` : "",
    summary.servicesCompleted > 0
      ? `услуг верфи завершено: ${summary.servicesCompleted}`
      : "",
    summary.missionsCompleted > 0
      ? `миссий завершено: ${summary.missionsCompleted}`
      : "",
  ].filter(Boolean);
  const spaceText = spaceParts.length ? ` (${spaceParts.join(", ")})` : "";

  if (options.offline && summary.shiftsCompleted > 1) {
    const sols = Math.floor(summary.shiftsCompleted / SHIFTS_PER_SOL);
    const shifts = summary.shiftsCompleted % SHIFTS_PER_SOL;
    const timePart =
      sols > 0 ? `${sols} сол(а) ${shifts} смен(ы)` : `${shifts} смен(ы)`;
    return `Колония работала автономно ${timePart}: завершено работ ${summary.ordersCompleted}${spaceText}${producedText}.`;
  }
  if (
    summary.ordersCompleted > 0 ||
    summary.shipsBuilt > 0 ||
    summary.servicesCompleted > 0 ||
    summary.missionsCompleted > 0
  ) {
    return `Завершено работ: ${summary.ordersCompleted}${spaceText}${producedText}. Экипаж готов к новым назначениям.`;
  }
  return `Сол ${state.sol}, смена ${state.shift}. Работы продолжаются.`;
}

/**
 * Догоняет симуляцию после возвращения игрока: считает реальное время
 * с последнего сохранения и прокручивает его одной сводкой.
 */
export function catchUpOffline(state: GameState, nowMs: number): TickSummary | null {
  if (!Number.isFinite(nowMs)) return null;
  if (!Number.isFinite(state.lastSeenAt)) state.lastSeenAt = nowMs;
  const awayMs = nowMs - state.lastSeenAt;
  state.lastSeenAt = nowMs;
  if (!Number.isFinite(awayMs) || awayMs < 1_000) return null;
  const summary = tick(state, awayMs, { offline: true });
  const producedParts = (Object.keys(summary.produced) as (keyof Resources)[])
    .filter((key) => (summary.produced[key] ?? 0) >= 1)
    .map((key) => `${RESOURCE_LABELS[key]} +${Math.floor(summary.produced[key]!)}`);
  const spaceParts = [
    summary.shipsBuilt > 0 ? `построено кораблей: ${summary.shipsBuilt}` : "",
    summary.servicesCompleted > 0
      ? `услуг верфи завершено: ${summary.servicesCompleted}`
      : "",
    summary.missionsCompleted > 0
      ? `миссий завершено: ${summary.missionsCompleted}`
      : "",
  ].filter(Boolean);
  addLog(
    state,
    `Пока вас не было: ${summary.shiftsCompleted} смен, завершено работ ${summary.ordersCompleted}${spaceParts.length ? " (" + spaceParts.join(", ") + ")" : ""}${producedParts.length ? " (" + producedParts.join(", ") + ")" : ""}.`,
    summary.brownoutShifts > 0 ? "warn" : "good"
  );
  return summary;
}
