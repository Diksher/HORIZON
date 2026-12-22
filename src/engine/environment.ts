import {
  Scene,
  HemisphericLight,
  DirectionalLight,
  Vector3,
  MeshBuilder,
  StandardMaterial,
  Color3,
  DynamicTexture,
} from "@babylonjs/core";

export function createEnvironment(scene: Scene): void {
  // -- свет --
  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.35;
  hemi.groundColor = new Color3(0.05, 0.07, 0.12);

  const sun = new DirectionalLight("sun", new Vector3(-0.5, -1, -0.3), scene);
  sun.intensity = 0.8;
  sun.position = new Vector3(20, 40, 20);

  // -- лунная поверхность --
  const ground = MeshBuilder.CreateGround(
    "ground",
    { width: 80, height: 80, subdivisions: 1 },
    scene
  );
  const gMat = new StandardMaterial("gMat", scene);
  gMat.diffuseColor = new Color3(0.12, 0.13, 0.16);
  gMat.specularColor = new Color3(0.05, 0.05, 0.06);
  gMat.emissiveColor = new Color3(0.01, 0.02, 0.03);
  ground.material = gMat;

  // тонкое светящееся кольцо-периметр
  const ring = MeshBuilder.CreateTorus(
    "ring",
    { diameter: 30, thickness: 0.05, tessellation: 96 },
    scene
  );
  ring.position.y = 0.02;
  const rMat = new StandardMaterial("rMat", scene);
  rMat.emissiveColor = new Color3(0.1, 0.5, 0.6);
  rMat.disableLighting = true;
  rMat.alpha = 0.5;
  ring.material = rMat;

  createStarfield(scene);
}

// процедурное звёздное небо без внешних ассетов
function createStarfield(scene: Scene): void {
  const w = 2048;
  const h = 1024;
  const tex = new DynamicTexture("stars", { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = Math.random() * 1.3 + 0.2;
    const a = Math.random() * 0.7 + 0.3;
    ctx.fillStyle = `rgba(200,230,255,${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.update();

  const sky = MeshBuilder.CreateBox("sky", { size: 400 }, scene);
  const skyMat = new StandardMaterial("skyMat", scene);
  skyMat.backFaceCulling = false;
  skyMat.emissiveTexture = tex;
  skyMat.disableLighting = true;
  skyMat.diffuseColor = new Color3(0, 0, 0);
  skyMat.specularColor = new Color3(0, 0, 0);
  sky.material = skyMat;
  sky.infiniteDistance = true;
}
