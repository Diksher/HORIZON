import { Engine, Scene, ArcRotateCamera, Vector3, Color4 } from "@babylonjs/core";

export interface SceneBundle {
  engine: Engine;
  scene: Scene;
  camera: ArcRotateCamera;
}

export function createScene(canvas: HTMLCanvasElement): SceneBundle {
  const engine = new Engine(canvas, true, {
    preserveDrawingBuffer: true,
    stencil: true,
    adaptToDeviceRatio: true,
  });

  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.02, 0.03, 0.06, 1);

  const camera = new ArcRotateCamera(
    "cam",
    -Math.PI / 2,
    1.05,
    26,
    new Vector3(0, 1.5, 0),
    scene
  );
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 10;
  camera.upperRadiusLimit = 60;
  camera.upperBetaLimit = Math.PI / 2.15;
  camera.wheelDeltaPercentage = 0.02;
  camera.panningSensibility = 0; // только орбита + зум, без панорамирования

  // лёгкое авто-вращение в простое — "живая" сцена
  camera.useAutoRotationBehavior = true;
  if (camera.autoRotationBehavior) {
    camera.autoRotationBehavior.idleRotationSpeed = 0.12;
    camera.autoRotationBehavior.idleRotationWaitTime = 4000;
    camera.autoRotationBehavior.idleRotationSpinupTime = 3000;
  }

  return { engine, scene, camera };
}
