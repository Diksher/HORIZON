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

export interface GameState {
  version: number;
  sol: number; // игровые дни
  resources: Resources;
  mode: Mode;
  aiName: string | null; // игрок назовёт позже
  readiness: Readiness;
}

export function createInitialState(): GameState {
  return {
    version: 1,
    sol: 1,
    resources: { regolith: 120, ice: 40, helium3: 8, energy: 100 },
    mode: "base",
    aiName: null,
    readiness: { cooperation: 0, responsibility: 0, wisdom: 0, humanity: 0 },
  };
}
