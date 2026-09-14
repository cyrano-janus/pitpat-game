import { NullEngine, Scene, UniversalCamera, Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { ROUTE_FIXTURE } from "../core/route/fixture";
import { validateRouteFile } from "../core/route/validate";
import { RouteWorld } from "./routeWorld";

/**
 * Baut die Welt mit Babylons NullEngine - ohne GPU, ohne Fenster. Das prueft
 * nicht, wie es AUSSIEHT, aber sehr wohl, dass Geometrie entsteht und dass
 * die Kamera der Strecke folgt statt auf der Z-Achse zu bleiben.
 */
function makeWorld() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera("c", new Vector3(0, 1.7, 0), scene);
  const file = validateRouteFile(structuredClone(ROUTE_FIXTURE), "fixture");
  return { scene, camera, world: RouteWorld.create(scene, camera, file), file };
}

describe("RouteWorld", () => {
  it("baut Fahrbahn, Gebaeude und Flaechen als wenige Meshes", () => {
    const { scene } = makeWorld();
    const names = scene.meshes.map((m) => m.name).sort();
    expect(names).toContain("route-road");
    expect(names).toContain("route-buildings");
    expect(names.some((n) => n.startsWith("route-area-"))).toBe(true);
    // Draw-Call-Budget ist 150 (docs/perf.md). Die ganze Runde als eine
    // Handvoll Meshes zu bauen ist der Grund, warum das reichlich passt.
    expect(scene.meshes.length).toBeLessThan(10);
  });

  it("die Fahrbahn hat Geometrie und laeuft ueber die ganze Runde", () => {
    const { scene, world } = makeWorld();
    const road = scene.getMeshByName("route-road")!;
    expect(road.getTotalVertices()).toBeGreaterThan(100);
    const box = road.getBoundingInfo().boundingBox;
    // Fixture ist ein 100-m-Quadrat; das Band muss es ausfuellen.
    expect(box.maximum.x - box.minimum.x).toBeGreaterThan(90);
    expect(world.lapLengthM).toBeGreaterThan(370); // 382,8 nach Verrundung, minus Glaettung
  });

  it("die Kamera folgt der Strecke statt der Z-Achse", () => {
    const { camera, world } = makeWorld();
    const seen: { x: number; z: number }[] = [];
    for (let d = 0; d < world.lapLengthM; d += 10) {
      world.update(d, 1 / 60);
      seen.push({ x: camera.position.x, z: camera.position.z });
    }
    // Auf der alten Geraden waere x IMMER 0 gewesen - genau das ist vorbei.
    expect(Math.max(...seen.map((p) => Math.abs(p.x)))).toBeGreaterThan(10);
    expect(camera.position.y).toBeCloseTo(1.7, 6);
  });

  it("dreht die Kamera in Kurven, aber nie schneller als erlaubt", () => {
    const { camera, world } = makeWorld();
    let previous = camera.rotation.y;
    let maxRateDegPerS = 0;
    const dt = 1 / 60;
    // 12 km/h = 3,33 m/s
    for (let d = 0; d < world.lapLengthM * 1.2; d += 3.33 * dt) {
      world.update(d, dt);
      let delta = camera.rotation.y - previous;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      maxRateDegPerS = Math.max(maxRateDegPerS, (Math.abs(delta) / dt) * (180 / Math.PI));
      previous = camera.rotation.y;
    }
    // Sie muss sich drehen - ein Quadrat hat vier rechte Winkel.
    expect(maxRateDegPerS).toBeGreaterThan(1);
    // Und nie schneller als die Grenze aus docs/PLAN.md §8.
    expect(maxRateDegPerS).toBeLessThanOrEqual(45 + 1e-6);
    // Kein Roll, kein Pitch - die uebelsten Achsen in der Ich-Perspektive.
    expect(camera.rotation.x).toBe(0);
    expect(camera.rotation.z).toBe(0);
  });

  it("laeuft ueber den Rundenwechsel hinweg weiter", () => {
    const { camera, world } = makeWorld();
    world.update(5, 1 / 60);
    const early = { x: camera.position.x, z: camera.position.z };
    world.update(world.lapLengthM + 5, 1 / 60);
    expect(camera.position.x).toBeCloseTo(early.x, 6);
    expect(camera.position.z).toBeCloseTo(early.z, 6);
  });
});
