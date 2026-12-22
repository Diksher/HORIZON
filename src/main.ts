import "./ui/styles.css";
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
import { loadState, saveState } from "./state/save";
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

  // Колония продолжала работать, пока игра была закрыта: догоняем время.
  const away = catchUpOffline(state, Date.now());
  if (away) {
    state.lastReport = `С возвращением. ${state.lastReport}`;
  }

  // M6: 3D подгружается лениво после HUD — стартовый бандл меньше,
  // игра управляется даже если WebGL недоступен.
  void (async () => {
    try {
      const [{ createScene }, { createEnvironment }, { createBase }] =
        await Promise.all([
          import("./engine/scene"),
          import("./engine/environment"),
          import("./engine/base"),
        ]);
      const { engine, scene } = createScene(canvas);
      createEnvironment(scene);
      createBase(scene);
      engine.runRenderLoop(() => scene.render());
      window.addEventListener("resize", () => engine.resize());
    } catch (error) {
      console.warn("3D scene unavailable, HUD-only mode", error);
    }
  })();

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
  const persist = () => {
    sync();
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

  save();
}

main();
