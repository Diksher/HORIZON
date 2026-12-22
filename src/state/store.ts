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
  /** Энергия, необходимая модулю на одну смену. */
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

export interface LogEntry {
  id: number;
  sol: number;
  shift: number;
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
  crewTotal: number;
  mode: Mode;
  aiName: string | null;
  readiness: Readiness;
  selectedFacilityId: string;
  log: LogEntry[];
  lastReport: string;
}

export const GAME_VERSION = 3;

/** Одна смена = 5 минут реального времени. Сол = 15 минут. */
export const SHIFT_DURATION_MS = 5 * 60 * 1000;
export const SHIFTS_PER_SOL = 3;
/** Предел накопителя энергии. */
export const ENERGY_CAP = 400;
/** Максимум реального времени, которое догоняется после возвращения. */
export const OFFLINE_CATCHUP_CAP_MS = 72 * 60 * 60 * 1000;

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
    crewTotal: 6,
    mode: "base",
    aiName: null,
    readiness: { cooperation: 0, responsibility: 0, wisdom: 0, humanity: 0 },
    selectedFacilityId: "command",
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
