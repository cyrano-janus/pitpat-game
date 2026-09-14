import {
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  Scene,
  ShadowGenerator,
  UniversalCamera,
  Vector3,
} from "@babylonjs/core";
import { createFirstPersonCamera } from "./camera";
import { Track } from "./track";

export interface GameScene {
  scene: Scene;
  camera: UniversalCamera;
  track: Track;
  pipeline: DefaultRenderingPipeline;
}

/**
 * M3-Look (docs/PLAN.md §2): dunkle Straße, ein schattenwerfendes Licht,
 * wenige farbige Punktlichter (siehe track.ts), Nebel, Post-Pipeline.
 *
 * Bewusst NICHT aktiv: Filmkorn und chromatische Aberration. Die
 * Perf-Baseline aus docs/perf.md zeigte 45 statt 60 fps mit allen fünf
 * Post-Effekten gleichzeitig auf der UHD 620 - das sind die beiden am
 * wenigsten spielrelevanten. Beide bleiben im Code vorbereitet und lassen
 * sich jederzeit wieder einschalten, sobald eine neue Perf-Messung das
 * hergibt.
 */
export async function createGameScene(engine: Engine): Promise<GameScene> {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.02, 0.02, 0.035, 1);

  // Dichter Nebel, Sichtweite bewusst kurz (Out-4-Blood-Stimmung).
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.035;
  scene.fogColor = new Color3(0.03, 0.03, 0.05);

  const camera = createFirstPersonCamera(scene);

  new HemisphericLight("ambient", new Vector3(0, 1, 0), scene).intensity = 0.12;

  // Das EINE schattenwerfende Echtzeitlicht (Budget: §2).
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.3), scene);
  sun.intensity = 0.35;
  const shadowGenerator = new ShadowGenerator(1024, sun);
  shadowGenerator.useExponentialShadowMap = true;
  shadowGenerator.blurKernel = 16;

  const track = await Track.create(scene, shadowGenerator);

  // Neon/Notbeleuchtung zum Leuchten bringen (siehe track.ts Lichtfarben).
  const glow = new GlowLayer("glow", scene);
  glow.intensity = 0.6;

  const pipeline = new DefaultRenderingPipeline("out4blood", true, scene, [camera]);
  pipeline.bloomEnabled = true;
  pipeline.bloomThreshold = 0.6;
  pipeline.bloomWeight = 0.5;
  pipeline.fxaaEnabled = true;
  pipeline.imageProcessingEnabled = true;
  pipeline.imageProcessing.vignetteEnabled = true;
  pipeline.imageProcessing.vignetteWeight = 2.5;
  pipeline.imageProcessing.contrast = 1.15;
  pipeline.imageProcessing.exposure = 0.9;
  pipeline.grainEnabled = false; // siehe Docstring
  pipeline.chromaticAberrationEnabled = false; // siehe Docstring

  return { scene, camera, track, pipeline };
}
