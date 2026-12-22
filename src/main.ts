import "./ui/styles.css";
import { createScene } from "./engine/scene";
import { createEnvironment } from "./engine/environment";
import { createBase } from "./engine/base";
import { mountHud } from "./ui/hud";
import {
  createInitialState,
  GAME_VERSION,
  SAVE_COMPATIBLE_VERSION,
  migrateLoadedState,
  type OrderKind,
  type ShipClass,
} from "./state/store";
import {
  cancelOrder,
  catchUpOffline,
  getFacility,
  startOrder,
  tick,
} from "./state/simulation";
import { backupState, loadState, saveState, saveStateNow } from "./state/save";
import { nameAi, resolveNarrativeChoice } from "./state/narrative";
import {
  cancelMission,
  cancelShipyardOrder,
  launchMission,
  repairShip,
  startShipyardOrder,
  upgradeShip,
} from "./state/space";

async function main() {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;

  // Старые совместимые сейвы переносятся без сброса прогресса.
  // Более новые версии не перезаписываем и не начинаем заново.
  const loaded = await loadState();
  const canMigrate =
    loaded &&
    loaded.version >= SAVE_COMPATIBLE_VERSION &&
    loaded.version <= GAME_VERSION;
  const state = loaded
    ? canMigrate
      ? migrateLoadedState(loaded)
      : loaded.version > GAME_VERSION
        ? loaded
        : createInitialState()
    : createInitialState();
  state.lastSeenAt = state.lastSeenAt ?? Date.now();

  // Сейв более новой версии нельзя терять: сохраняем его исходную копию
  // отдельно, прежде чем текущая версия продолжит игру и перезапишет слот.
  const newerSave = Boolean(loaded && loaded.version > GAME_VERSION);
  if (newerSave && loaded) await backupState(loaded);

  // Колония продолжала работать, пока игра была закрыта: догоняем время.
  const away = catchUpOffline(state, Date.now());
  if (away) {
    state.lastReport = `С возвращением. ${state.lastReport}`;
  }
  if (newerSave) {
    state.lastReport =
      "Сохранение создано более новой версией игры; резервная копия сохранена. " +
      state.lastReport;
  }

  // Без WebGL игра остаётся управляемой: интерфейс работает поверх пустого холста.
  let engine: ReturnType<typeof createScene>["engine"] | null = null;
  let scene: ReturnType<typeof createScene>["scene"] | null = null;
  try {
    const bundle = createScene(canvas);
    engine = bundle.engine;
    scene = bundle.scene;
    createEnvironment(scene);
    createBase(scene);
  } catch (error) {
    console.warn("3D-сцена недоступна", error);
    engine?.dispose();
    engine = null;
    scene = null;
    document.body.classList.add("no-3d");
    const notice = document.createElement("div");
    notice.className = "scene-notice";
    notice.setAttribute("role", "status");
    notice.textContent =
      "3D-сцена недоступна на этом устройстве · интерфейс работает в текстовом режиме";
    document.body.appendChild(notice);
    state.lastReport = `3D-сцена недоступна на этом устройстве. ${state.lastReport}`;
  }

  let last = Date.now();
  let lastSave = last;

  // Синхронизируем состояние с Unix-time перед любым действием игрока.
  const sync = () => {
    const now = Date.now();
    const delta = now - last;
    if (delta <= 0) return null;
    last = now;
    return tick(state, delta);
  };

  const save = () => {
    lastSave = Date.now();
    void saveState(state);
  };

  // При закрытии или скрытии вкладки сначала догоняем время, затем сохраняем.
  // Журнал пишется синхронно: IndexedDB может не успеть зафиксировать запись.
  const persist = () => {
    sync();
    saveStateNow(state);
    save();
  };

  let hud: ReturnType<typeof mountHud>;
  hud = mountHud(hudRoot, state, {
    onMode: (mode) => {
      sync();
      state.mode = mode;
      hud.update(state);
      save();
    },
    onSelectFacility: (id) => {
      sync();
      if (getFacility(state, id)) {
        state.selectedFacilityId = id;
      }
      hud.update(state);
      save();
    },
    onStartOrder: (kind: OrderKind, facilityId: string, repeat: boolean) => {
      sync();
      startOrder(state, kind, facilityId, { repeat });
      hud.update(state);
      save();
    },
    onCancelOrder: (orderId: string) => {
      sync();
      cancelOrder(state, orderId);
      hud.update(state);
      save();
    },
    onBuildShip: (shipClass: ShipClass) => {
      sync();
      startShipyardOrder(state, shipClass);
      hud.update(state);
      save();
    },
    onLaunchMission: (targetId: string) => {
      sync();
      launchMission(state, targetId);
      hud.update(state);
      save();
    },
    onCancelMission: (missionId: string) => {
      sync();
      cancelMission(state, missionId);
      hud.update(state);
      save();
    },
    onCancelBuild: (orderId: string) => {
      sync();
      cancelShipyardOrder(state, orderId);
      hud.update(state);
      save();
    },
    onRepairShip: (shipId: string) => {
      sync();
      repairShip(state, shipId);
      hud.update(state);
      save();
    },
    onUpgradeShip: (shipId: string) => {
      sync();
      upgradeShip(state, shipId);
      hud.update(state);
      save();
    },
    onNameAi: (name: string) => {
      sync();
      nameAi(state, name);
      hud.update(state);
      save();
    },
    onNarrativeChoice: (choiceId: string) => {
      sync();
      resolveNarrativeChoice(state, choiceId);
      hud.update(state);
      save();
    },
  });

  // Реальное время: смена идёт сама, работы выполняются и накапливают ресурсы.
  // Шаг считается от Date.now(), поэтому троттлинг фоновых вкладок не ломает темп.
  window.setInterval(() => {
    const summary = sync();
    if (summary) hud.update(state);
    const now = Date.now();
    if (
      summary &&
      (summary.shiftsCompleted > 0 || now - lastSave > 30_000)
    ) {
      save();
    }
  }, 1000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      persist();
    } else {
      persist();
      hud.update(state);
    }
  });
  window.addEventListener("beforeunload", persist);
  window.addEventListener("pagehide", persist);

  if (engine && scene) {
    const activeEngine = engine;
    const activeScene = scene;
    activeEngine.runRenderLoop(() => activeScene.render());
    window.addEventListener("resize", () => activeEngine.resize());
  }

  save();
}

main();
