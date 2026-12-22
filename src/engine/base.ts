import {
  Scene,
  MeshBuilder,
  StandardMaterial,
  Color3,
  TransformNode,
} from "@babylonjs/core";

// Заглушка лунной базы: кластер модулей с голографическими акцентами.
// В M1 сюда придёт реальная расстановка модулей из данных.
export function createBase(scene: Scene): void {
  const root = new TransformNode("baseRoot", scene);
  const accent = new Color3(0.1, 0.7, 0.85);

  const matHull = new StandardMaterial("hull", scene);
  matHull.diffuseColor = new Color3(0.2, 0.22, 0.26);
  matHull.specularColor = new Color3(0.1, 0.1, 0.12);

  const matGlow = new StandardMaterial("glow", scene);
  matGlow.emissiveColor = accent;
  matGlow.disableLighting = true;

  function mod(opts: {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    glow?: boolean;
  }) {
    const m = MeshBuilder.CreateBox(
      "mod",
      { width: opts.w, height: opts.h, depth: opts.d },
      scene
    );
    m.position.set(opts.x, opts.h / 2, opts.z);
    m.material = opts.glow ? matGlow : matHull;
    m.parent = root;
    return m;
  }

  // центральный командный блок
  mod({ x: 0, z: 0, w: 3, h: 2, d: 3, glow: true });
  // жилые модули
  mod({ x: -5, z: 2, w: 2, h: 1.6, d: 2 });
  mod({ x: 5, z: -2, w: 2, h: 1.6, d: 2 });
  mod({ x: 2, z: 5, w: 2, h: 1.4, d: 2 });
  // солнечные панели (тонкие светящиеся)
  mod({ x: -8, z: -4, w: 0.2, h: 2.4, d: 4, glow: true });
  mod({ x: 8, z: 4, w: 0.2, h: 2.4, d: 4, glow: true });
  // антенна
  const mast = MeshBuilder.CreateCylinder("mast", { height: 5, diameter: 0.2 }, scene);
  mast.position.set(0, 2.5, -4);
  mast.material = matHull;
  mast.parent = root;
  const dish = MeshBuilder.CreateSphere("dish", { diameter: 1.4, slice: 0.5 }, scene);
  dish.position.set(0, 5, -4);
  dish.material = matGlow;
  dish.parent = root;
}
