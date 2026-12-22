import "./ui/styles.css";
import { createScene } from "./engine/scene";
import { createEnvironment } from "./engine/environment";
import { createBase } from "./engine/base";
import { mountHud } from "./ui/hud";
import {
  createInitialState,
  migrateState,
  type OrderKind,
  type Resources,
} from "./state/store";
import {
  getFacility,
  startOrder,
  syncSimulation,
  type SyncResult,
} from "./state/simulation";
import { loadState, saveState } from "./state/save";

const RESOURCE_LABELS: Record<keyof Resources, string> = {
  regolith: "реголит",
  ice: "лёд",
  helium3: "He-3",
  energy: "энергия",
};

function formatElapsed(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}

function describeAway(result: SyncResult, elapsedMs: number): string {
  const parts: string[] = [
    `Вас не было ${formatElapsed(elapsedMs)} — прошло смен: ${result.shifts}.`,
  ];
  parts.push(
    result.completed > 0
      ? `Экипаж завершил работ: ${result.completed}.`
      : "Активных работ не было — база работала в дежурном режиме."
  );
  const gained = (Object.keys(result.gained) as (keyof Resources)[])
    .filter((key) => result.gained[key] > 0)
    .map((key) => `+${Math.round(result.gained[key])} ${RESOURCE_LABELS[key]}`);
  if (gained.length > 0) parts.push(`Получено: ${gained.join(", ")}.`);
  if (result.deficitShifts > 0) {
    parts.push(`Энергодефицит смен: ${result.deficitShifts} — технику стоит проверить.`);
  }
  return parts.join(" ");
}

async function main() {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;

  const loaded = await loadState();
  const state = migrateState(loaded) ?? createInitialState(Date.now());

  const { engine, scene } = createScene(canvas);
  createEnvironment(scene);
  createBase(scene);

  let hud: ReturnType<typeof mountHud>;
  const refresh = () => {
    hud.update(state);
    void saveState(state);
  };

  hud = mountHud(hudRoot, state, {
    onMode: (mode) => {
      state.mode = mode;
      refresh();
    },
    onSelectFacility: (id) => {
      if (getFacility(state, id)) {
        state.selectedFacilityId = id;
        refresh();
      }
    },
    onStartOrder: (kind: OrderKind, facilityId: string) => {
      startOrder(state, kind, facilityId);
      refresh();
    },
  });

  // Досчёт времени, прошедшего пока игра была закрыта.
  const now = Date.now();
  const absenceMs = now - state.shiftAnchorMs;
  const away = syncSimulation(state, now);
  if (away.shifts > 0) {
    const text = describeAway(away, absenceMs);
    state.lastReport = text;
    hud.update(state);
    hud.showAway(text);
    void saveState(state);
  }

  // Живые часы: раз в секунду проверяем, не прошла ли смена.
  // Сами работы считаются в syncSimulation — время идёт непрерывно.
  const tick = () => {
    const t = Date.now();
    const result = syncSimulation(state, t);
    if (result.shifts > 0) {
      refresh();
    } else {
      hud.tick(state, t);
    }
  };
  window.setInterval(tick, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });

  const AUTOSAVE_MS = 20000;
  window.setInterval(() => void saveState(state), AUTOSAVE_MS);
  window.addEventListener("beforeunload", () => void saveState(state));

  engine.runRenderLoop(() => scene.render());
  window.addEventListener("resize", () => engine.resize());
}

main();
