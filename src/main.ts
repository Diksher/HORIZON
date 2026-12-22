import "./ui/styles.css";
import { createScene } from "./engine/scene";
import { createEnvironment } from "./engine/environment";
import { createBase } from "./engine/base";
import { mountHud } from "./ui/hud";
import { createInitialState } from "./state/store";
import { loadState, saveState } from "./state/save";

async function main() {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;

  // -- состояние (сейв/лоад через IndexedDB) --
  const loaded = await loadState();
  const state = loaded ?? createInitialState();

  // -- 3D --
  const { engine, scene } = createScene(canvas);
  createEnvironment(scene);
  createBase(scene);

  // -- HUD --
  const hud = mountHud(hudRoot, state, (mode) => {
    state.mode = mode;
    hud.update(state);
    void saveState(state);
  });

  // заглушка "живой" экономики, чтобы интерфейс дышал (M1 заменит на настоящий тик)
  window.setInterval(() => {
    state.sol += 1;
    state.resources.regolith += 2;
    state.resources.ice += 1;
    state.resources.energy = Math.min(200, state.resources.energy + 1);
    hud.update(state);
    void saveState(state);
  }, 5000);

  window.addEventListener("beforeunload", () => void saveState(state));

  engine.runRenderLoop(() => scene.render());
  window.addEventListener("resize", () => engine.resize());
}

main();
