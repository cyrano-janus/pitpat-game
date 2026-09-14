/**
 * Perf-Baseline-Szene (M0, docs/PLAN.md §2 und §10).
 *
 * Zweck: eine Szene mit realistischem Aufbau (ein Schattenlicht, drei
 * Punktlichter, Nebel, volle Post-Pipeline, ~300k Dreiecke) bauen und die
 * fps auf dem T490 messen, BEVOR ueber Look/Post-FX-Umfang in M3 entschieden
 * wird. Kein Gameplay, keine echte Strecke - nur Lastprofil.
 */
import {
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Matrix,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  ShadowGenerator,
  UniversalCamera,
  Vector3,
} from "@babylonjs/core";

export interface SceneStats {
  triangleCount: number;
}

export function createPerfBaselineScene(
  engine: Engine,
  canvas: HTMLCanvasElement,
): { scene: Scene; stats: SceneStats } {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.02, 0.02, 0.03, 1);

  // Nebel - kurze Sichtweite, wie im Plan gefordert (Out-4-Blood-Look).
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.02;
  scene.fogColor = new Color3(0.03, 0.03, 0.05);

  const camera = new UniversalCamera("camera", new Vector3(0, 1.7, -10), scene);
  camera.attachControl(canvas, true);
  camera.speed = 0.4;
  camera.minZ = 0.1;
  camera.maxZ = 200;

  // Schwaches Umgebungslicht, damit nichts komplett absaeuft.
  new HemisphericLight("ambient", new Vector3(0, 1, 0), scene).intensity = 0.15;

  // Das EINE schattenwerfende Echtzeitlicht (Budget: §2).
  const sun = new DirectionalLight("sun", new Vector3(-0.5, -1, 0.3), scene);
  sun.intensity = 0.8;
  const shadowGenerator = new ShadowGenerator(1024, sun);
  shadowGenerator.useExponentialShadowMap = true;
  shadowGenerator.blurKernel = 16;

  // Drei farbige Punktlichter ohne Schatten (Notbeleuchtung / Tonnenfeuer / Neon).
  const pointLightColors: [Vector3, Color3][] = [
    [new Vector3(-4, 2, 0), new Color3(1, 0.3, 0.2)],
    [new Vector3(4, 2, 5), new Color3(0.2, 0.6, 1)],
    [new Vector3(0, 2, 15), new Color3(0.3, 1, 0.4)],
  ];
  for (const [position, color] of pointLightColors) {
    const light = new PointLight(`point-${position.toString()}`, position, scene);
    light.diffuse = color;
    light.intensity = 0.6;
    light.range = 12;
  }

  // Boden, nimmt Schatten an.
  const ground = MeshBuilder.CreateGround("ground", { width: 60, height: 60 }, scene);
  const groundMaterial = new PBRMaterial("groundMat", scene);
  groundMaterial.metallic = 0.1;
  groundMaterial.roughness = 0.4;
  groundMaterial.albedoColor = new Color3(0.05, 0.05, 0.06);
  ground.material = groundMaterial;
  ground.receiveShadows = true;

  // ~300k Dreiecke via Thin Instances - so wie im Plan fuer wiederkehrende
  // Requisiten vorgesehen (ein Draw Call pro Mesh, egal wie viele Kopien).
  const prop = MeshBuilder.CreateTorusKnot(
    "prop",
    { radius: 0.6, tube: 0.25, radialSegments: 64, tubularSegments: 64 },
    scene,
  );
  const propMaterial = new PBRMaterial("propMat", scene);
  propMaterial.metallic = 0.6;
  propMaterial.roughness = 0.35;
  propMaterial.albedoColor = new Color3(0.15, 0.15, 0.18);
  prop.material = propMaterial;
  shadowGenerator.addShadowCaster(prop);

  const trianglesPerProp = 64 * 64 * 2; // Standard-Tessellation von CreateTorusKnot
  const propCount = 36; // 36 * 8192 ≈ 295.000 Dreiecke
  const matrices = new Float32Array(16 * propCount);
  let offset = 0;
  for (let i = 0; i < propCount; i++) {
    const x = ((i % 6) - 2.5) * 6;
    const z = Math.floor(i / 6) * 6;
    const matrix = Matrix.Translation(x, 1, z);
    matrix.copyToArray(matrices, offset);
    offset += 16;
  }
  prop.thinInstanceSetBuffer("matrix", matrices, 16);

  // Post-Processing-Pipeline (Bloom, FXAA, Vignette, Filmkorn, chromatische
  // Aberration) - wie im Plan als Baustein fuer den Out-4-Blood-Look genannt.
  const pipeline = new DefaultRenderingPipeline("default", true, scene, [camera]);
  pipeline.bloomEnabled = true;
  pipeline.bloomThreshold = 0.6;
  pipeline.bloomWeight = 0.4;
  pipeline.fxaaEnabled = true;
  pipeline.grainEnabled = true;
  pipeline.grain.intensity = 12;
  pipeline.imageProcessingEnabled = true;
  pipeline.imageProcessing.vignetteEnabled = true;
  pipeline.imageProcessing.vignetteWeight = 2;
  pipeline.chromaticAberrationEnabled = true;
  pipeline.chromaticAberration.aberrationAmount = 8;

  const triangleCount = 2 /* ground */ + propCount * trianglesPerProp;

  return { scene, stats: { triangleCount } };
}
