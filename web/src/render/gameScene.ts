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
import { loadRoute } from "../core/route/load";
import { createFirstPersonCamera } from "./camera";
import { RouteWorld } from "./routeWorld";
import { StraightWorld } from "./straightWorld";
import type { World } from "./world";

export interface GameScene {
  scene: Scene;
  camera: UniversalCamera;
  world: World;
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
export async function createGameScene(engine: Engine, routeId?: string): Promise<GameScene> {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.02, 0.02, 0.035, 1);

  // Dichter Nebel, Sichtweite bewusst kurz (Out-4-Blood-Stimmung).
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.018; // Startwert; ab dem ersten Bild fuehrt threatFx.ts ihn
  scene.fogColor = new Color3(0.03, 0.03, 0.05);

  const camera = createFirstPersonCamera(scene);

  new HemisphericLight("ambient", new Vector3(0, 1, 0), scene).intensity = 0.12;

  // Das EINE schattenwerfende Echtzeitlicht (Budget: §2).
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.3), scene);
  sun.intensity = 0.35;
  const shadowGenerator = new ShadowGenerator(1024, sun);
  shadowGenerator.useExponentialShadowMap = true;
  shadowGenerator.blurKernel = 16;

  // Die Strecke ist eine Einstellung, keine Architekturfrage - dasselbe
  // Muster wie die Telemetriequelle in main.ts. Faellt das Laden aus, wird
  // die Gerade gelaufen statt gar nichts: docs/assets.md haelt fest, was ein
  // fehlendes Asset im Bootstrap anrichtet (schwarzer Bildschirm ohne
  // Meldung), und das soll sich nicht wiederholen.
  let world: World;
  if (routeId) {
    try {
      world = RouteWorld.create(scene, camera, await loadRoute(routeId));
    } catch (error) {
      console.error(`[route] "${routeId}" nicht ladbar - es wird die Gerade gelaufen.`, error);
      world = await StraightWorld.create(scene, camera, shadowGenerator);
    }
  } else {
    world = await StraightWorld.create(scene, camera, shadowGenerator);
  }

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

  return { scene, camera, world, pipeline };
}
