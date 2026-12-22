import "./ui/styles.css";
import { createScene } from "./engine/scene";
import { createEnvironment } from "./engine/environment";
import { createBase } from "./engine/base";
import { mountHud } from "./ui/hud";
import {
  createInitialState,
  GAME_VERSION,
  type OrderKind,
} from "./state/store";
import { cancelOrder, catchUpOffline, getFacility, startOrder, tick } from "./state/simulation";
import { loadState, saveState } from "./state/save";

async function main() {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;

  // Сейвы старых версий несовместимы с реалтайм-моделью — начинаем заново.
  const loaded = await loadState();
  const state = loaded?.version === GAME_VERSION ? loaded : createInitialState();
  state.lastSeenAt = state.lastSeenAt ?? Date.now();

  // Колония продолжала работать, пока игра была закрыта: догоняем время.
  const away = catchUpOffline(state, Date.now());
  if (away) {
    state.lastReport = `С возвращением. ${state.lastReport}`;
  }

  const { engine, scene } = createScene(canvas);
  createEnvironment(scene);
  createBase(scene);

  const hud = mountHud(hudRoot, state, {
    onMode: (mode) => {
      state.mode = mode;
      hud.update(state);
      void saveState(state);
    },
    onSelectFacility: (id) => {
      if (getFacility(state, id)) {
        state.selectedFacilityId = id;
        hud.update(state);
      }
    },
    onStartOrder: (kind: OrderKind, facilityId: string, repeat: boolean) => {
      startOrder(state, kind, facilityId, { repeat });
      hud.update(state);
      void saveState(state);
    },
    onCancelOrder: (orderId: string) => {
      cancelOrder(state, orderId);
      hud.update(state);
      void saveState(state);
    },
  });

  // Реальное время: смена идёт сама, работы выполняются и накапливают ресурсы.
  // Шаг считается от Date.now(), поэтому троттлинг фоновых вкладок не ломает темп.
  let last = Date.now();
  let lastSave = Date.now();
  window.setInterval(() => {
    const now = Date.now();
    const delta = now - last;
    last = now;
    if (delta <= 0) return;
    const summary = tick(state, delta);
    hud.update(state);
    if (summary.shiftsCompleted > 0 || now - lastSave > 30_000) {
      lastSave = now;
      void saveState(state);
    }
  }, 1000);

  const persist = () => {
    state.lastSeenAt = Date.now();
    void saveState(state);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persist();
  });
  window.addEventListener("beforeunload", persist);
  window.addEventListener("pagehide", persist);

  engine.runRenderLoop(() => scene.render());
  window.addEventListener("resize", () => engine.resize());

  void saveState(state);
}

main();
