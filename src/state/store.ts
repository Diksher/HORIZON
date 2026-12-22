export interface Resources {
  regolith: number;
  ice: number;
  helium3: number;
  energy: number;
}

export interface Readiness {
  cooperation: number;
  responsibility: number;
  wisdom: number;
  humanity: number;
}

export type Mode = "base" | "shipyard" | "map" | "system";

export type FacilityKind =
  | "command"
  | "habitat"
  | "lifeSupport"
  | "solar"
  | "extractor";

export type FacilityStatus = "nominal" | "attention" | "offline";

export interface Facility {
  id: string;
  name: string;
  kind: FacilityKind;
  condition: number;
  status: FacilityStatus;
  /** Энергопотребление базы в смену. */
  powerDraw: number;
}

export type OrderKind =
  | "inspect"
  | "maintain"
  | "extractRegolith"
  | "extractIce"
  | "generatePower";

export type OrderStatus = "active" | "done";

export interface WorkOrder {
  id: string;
  facilityId: string;
  kind: OrderKind;
  title: string;
  crew: number;
  shiftsTotal: number;
  shiftsLeft: number;
  /** Сколько миллисекунд текущей смены работа уже выполняется. */
  progressMs: number;
  /** Сколько продукта уже выдано (для точного итога). */
  produced: number;
  /** Циклическая работа: после завершения назначается заново, пока хватает ресурсов. */
  repeat: boolean;
  status: OrderStatus;
}

export type ShipClass = "survey" | "tug" | "hauler";
export type ShipStatus = "docked" | "shipyard" | "mission";

export interface Ship {
  id: string;
  name: string;
  class: ShipClass;
  status: ShipStatus;
  condition: number;
  /** 1 — исходная комплектация, 2–3 — улучшения верфи. */
  upgradeLevel?: number;
}

export type ShipyardOrderStatus = "active" | "done" | "cancelled";

export interface ShipyardOrder {
  id: string;
  shipClass: ShipClass;
  durationMs: number;
  remainingMs: number;
  status: ShipyardOrderStatus;
  /** По умолчанию — постройка нового корабля. */
  operation?: "build" | "repair" | "upgrade";
  /** Цель ремонт/улучшения; для постройки не используется. */
  shipId?: string;
}

export type MissionStatus = "active" | "done" | "cancelled";

export interface Mission {
  id: string;
  shipId: string;
  targetId: string;
  title: string;
  crew: number;
  durationMs: number;
  remainingMs: number;
  progressMs: number;
  status: MissionStatus;
}

export interface LogEntry {
  id: number;
  sol: number;
  shift: number;
  text: string;
  tone: "info" | "warn" | "good";
}

export type AiSpeaker = "ai" | "colony" | "system";
export type CorporationDeal = "none" | "accepted" | "declined";
export type ContactStatus = "unknown" | "open" | "corporate";

export interface AiMessage {
  id: string;
  sol: number;
  shift: number;
  speaker: AiSpeaker;
  text: string;
  tone: "info" | "warn" | "good";
}

export interface GameState {
  version: number;
  sol: number;
  /** Три смены в сол; смена идёт в реальном времени. */
  shift: number;
  /** Сколько миллисекунд текущей смены уже прошло. */
  shiftElapsedMs: number;
  /** Метка времени последнего сохранения — для догона после возвращения. */
  lastSeenAt: number;
  resources: Resources;
  facilities: Facility[];
  orders: WorkOrder[];
  ships: Ship[];
  shipyardOrders: ShipyardOrder[];
  missions: Mission[];
  crewTotal: number;
  mode: Mode;
  aiName: string | null;
  aiMessages: AiMessage[];
  resolvedEvents: string[];
  corporationDeal: CorporationDeal;
  contactStatus: ContactStatus;
  readiness: Readiness;
  /** Сколько He-3 уже удержала «Аврора» как долю с грузов (M6, длительные последствия). */
  corporateTributePaid: number;
  selectedFacilityId: string;
  selectedTargetId: string;
  log: LogEntry[];
  lastReport: string;
}

export const GAME_VERSION = 7;
export const SAVE_COMPATIBLE_VERSION = 4;

/** Одна смена = 5 минут реального времени. Сол = 15 минут. */
export const SHIFT_DURATION_MS = 5 * 60 * 1000;
export const SHIFTS_PER_SOL = 3;
/** Предел накопителя энергии. */
export const ENERGY_CAP = 400;
/** Максимум реального времени, которое догоняется после возвращения. */
export const OFFLINE_CATCHUP_CAP_MS = 72 * 60 * 60 * 1000;

/**
 * Мягкая миграция сохранений: добавляет новые необязательные поля, не сбрасывая
 * ресурсы, экипаж, очереди или активные миссии. Старые корабли получают уровень 1.
 */
export function migrateLoadedState(raw: Partial<GameState>): GameState {
  const initial = createInitialState();
  const state: GameState = {
    ...initial,
    ...raw,
    version: GAME_VERSION,
    resources: { ...initial.resources, ...(raw.resources ?? {}) },
    readiness: { ...initial.readiness, ...(raw.readiness ?? {}) },
    facilities: Array.isArray(raw.facilities) ? raw.facilities : initial.facilities,
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    ships: (Array.isArray(raw.ships) ? raw.ships : initial.ships).map((ship) => ({
      ...ship,
      upgradeLevel: ship.upgradeLevel ?? 1,
    })),
    shipyardOrders: (
      Array.isArray(raw.shipyardOrders) ? raw.shipyardOrders : []
    ).map((order) => ({ ...order, operation: order.operation ?? "build" })),
    missions: Array.isArray(raw.missions) ? raw.missions : [],
    aiMessages: Array.isArray(raw.aiMessages) ? raw.aiMessages : initial.aiMessages,
    resolvedEvents: Array.isArray(raw.resolvedEvents) ? raw.resolvedEvents : [],
    corporationDeal: raw.corporationDeal ?? "none",
    contactStatus: raw.contactStatus ?? "unknown",
    corporateTributePaid:
      Number.isFinite(raw.corporateTributePaid) && (raw.corporateTributePaid ?? 0) >= 0
        ? (raw.corporateTributePaid as number)
        : 0,
    log: Array.isArray(raw.log) ? raw.log : initial.log,
  };

  // Если операция уже сохранена, корабль не должен одновременно числиться свободным.
  for (const order of state.shipyardOrders) {
    if (!order.operation || order.operation === "build" || !order.shipId) continue;
    const ship = state.ships.find((item) => item.id === order.shipId);
    if (ship?.status === "docked" && order.status === "active") {
      ship.status = "shipyard";
    }
  }
  return state;
}

export function createInitialState(): GameState {
  return {
    version: GAME_VERSION,
    sol: 1,
    shift: 1,
    shiftElapsedMs: 0,
    lastSeenAt: Date.now(),
    resources: { regolith: 120, ice: 40, helium3: 8, energy: 100 },
    facilities: [
      {
        id: "command",
        name: "Командный модуль",
        kind: "command",
        condition: 94,
        status: "nominal",
        powerDraw: 2,
      },
      {
        id: "habitat",
        name: "Жилой модуль",
        kind: "habitat",
        condition: 88,
        status: "nominal",
        powerDraw: 1,
      },
      {
        id: "life-support",
        name: "Жизнеобеспечение",
        kind: "lifeSupport",
        condition: 76,
        status: "attention",
        powerDraw: 3,
      },
      {
        id: "solar",
        name: "Солнечная ферма",
        kind: "solar",
        condition: 91,
        status: "nominal",
        powerDraw: 0,
      },
      {
        id: "extractor",
        name: "Добывающий комплекс",
        kind: "extractor",
        condition: 72,
        status: "attention",
        powerDraw: 4,
      },
    ],
    orders: [],
    ships: [
      {
        id: "ship-survey-1",
        name: "Горизонт-1",
        class: "survey",
        status: "docked",
        condition: 100,
        upgradeLevel: 1,
      },
    ],
    shipyardOrders: [],
    missions: [],
    crewTotal: 6,
    mode: "base",
    aiName: null,
    aiMessages: [
      {
        id: "welcome",
        sol: 1,
        shift: 1,
        speaker: "ai",
        text:
          "Сигнал принят. Мы ещё не знаем, кто отправил его. " +
          "Назовите канал — и мы начнём разговор.",
        tone: "info",
      },
    ],
    resolvedEvents: [],
    corporationDeal: "none",
    contactStatus: "unknown",
    readiness: { cooperation: 0, responsibility: 0, wisdom: 0, humanity: 0 },
    corporateTributePaid: 0,
    selectedFacilityId: "command",
    selectedTargetId: "lunar-orbit",
    log: [
      {
        id: 1,
        sol: 1,
        shift: 1,
        text: "База готова. Назначьте работы — колония продолжит их сама.",
        tone: "info",
      },
    ],
    lastReport: "Симуляция идёт в реальном времени. Назначьте работы экипажу.",
  };
}
