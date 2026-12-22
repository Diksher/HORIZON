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
  /** Энергия, потребляемая модулем за смену. */
  powerDraw: number;
  /** Энергия, вырабатываемая модулем за смену. */
  powerOutput?: number;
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
  /** Текущая смена в соле (1..SHIFTS_PER_SOL). */
  shift: number;
  /**
   * Метка реального времени (мс), с которой началась текущая смена.
   * Симуляция досчитывает прошедшие смены от неё, поэтому время идёт
   * и пока игрок отсутствует, и после закрытия вкладки.
   */
  shiftAnchorMs: number;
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

/** Одна смена длится 5 реальных минут; сол — 3 смены (15 минут). */
export const SHIFT_MINUTES = 5;
export const SHIFTS_PER_SOL = 3;
export const SHIFT_MS = SHIFT_MINUTES * 60 * 1000;
export const SOLAR_OUTPUT = 10;
export const ENERGY_CAP = 200;
export const GAME_VERSION = 3;

export function createInitialState(now = Date.now()): GameState {
  return {
    version: GAME_VERSION,
    sol: 1,
    shift: 1,
    shiftAnchorMs: now,
    resources: { regolith: 120, ice: 40, helium3: 8, energy: 80 },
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
        powerDraw: 2,
      },
      {
        id: "life-support",
        name: "Жизнеобеспечение",
        kind: "lifeSupport",
        condition: 90,
        status: "nominal",
        powerDraw: 3,
      },
      {
        id: "solar",
        name: "Солнечная ферма",
        kind: "solar",
        condition: 94,
        status: "nominal",
        powerDraw: 0,
        powerOutput: SOLAR_OUTPUT,
      },
      {
        id: "extractor",
        name: "Добывающий комплекс",
        kind: "extractor",
        condition: 85,
        status: "nominal",
        powerDraw: 3,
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
        text: "База вышла на связь. Назначьте экипаж на работы — они идут в реальном времени.",
        tone: "info",
      },
    ],
    lastReport: "Смена идёт. Назначьте работу — она выполнится сама, даже если выйти из игры.",
  };
}

/** Приводит старые сохранения к актуальной модели. null — сейв слишком старый. */
export function migrateState(raw: unknown, now = Date.now()): GameState | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<GameState>;
  if (candidate.version === GAME_VERSION && Array.isArray(candidate.facilities)) {
    return candidate as GameState;
  }
  if (candidate.version === 2 && Array.isArray(candidate.facilities)) {
    const fresh = createInitialState(now);
    const solar = candidate.facilities.find((f) => f.kind === "solar");
    if (solar) solar.powerOutput = SOLAR_OUTPUT;
    return {
      ...fresh,
      sol: candidate.sol ?? fresh.sol,
      shift: candidate.shift ?? fresh.shift,
      resources: { ...fresh.resources, ...(candidate.resources ?? {}) },
      facilities: candidate.facilities as Facility[],
      orders: (candidate.orders ?? []).filter((order) => order.status === "active"),
      crewTotal: candidate.crewTotal ?? fresh.crewTotal,
      readiness: { ...fresh.readiness, ...(candidate.readiness ?? {}) },
      log: candidate.log ?? fresh.log,
      lastReport: fresh.lastReport,
      shiftAnchorMs: now,
    };
  }
  return null;
}
