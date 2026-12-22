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
import { advanceShift, getFacility, startOrder } from "./state/simulation";
import { loadState, saveState } from "./state/save";

async function main() {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;

  // Старые M0-сейвы не содержат модулей и работ; начинаем с новой модели.
  const loaded = await loadState();
  const state = loaded?.version === GAME_VERSION ? loaded : createInitialState();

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
    onAdvanceShift: () => {
      advanceShift(state);
      refresh();
    },
  });

  // Нет setInterval: симуляция не идёт, пока игрок не завершит смену.
  window.addEventListener("beforeunload", () => void saveState(state));

  engine.runRenderLoop(() => scene.render());
  window.addEventListener("resize", () => engine.resize());
}

main();
