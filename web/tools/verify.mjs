import { readFileSync } from "node:fs";
import { createServer } from "vite";
const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
  const bjs = await server.ssrLoadModule("@babylonjs/core");
  const { RouteWorld } = await server.ssrLoadModule("/src/render/routeWorld.ts");
  const { validateRouteFile } = await server.ssrLoadModule("/src/core/route/validate.ts");

  const file = validateRouteFile(JSON.parse(readFileSync(process.argv[2], "utf-8")), process.argv[2]);
  const engine = new bjs.NullEngine();
  const scene = new bjs.Scene(engine);
  const camera = new bjs.UniversalCamera("c", new bjs.Vector3(0, 1.7, 0), scene);

  const t0 = Date.now();
  const world = RouteWorld.create(scene, camera, file);
  const buildMs = Date.now() - t0;

  let tris = 0;
  console.log(`Strecke : ${world.name}, Runde ${world.lapLengthM.toFixed(1)} m`);
  console.log(`Aufbau  : ${buildMs} ms`);
  console.log(`Meshes  : ${scene.meshes.length}`);
  for (const m of scene.meshes) {
    // Thin Instances mitzaehlen - sonst meldet das Werkzeug die Basis-Mesh
    // und behauptet, eine Welt mit 700 Baeumen koste 144 Dreiecke.
    const inst = Math.max(1, m.thinInstanceCount || 1);
    const n = (m.getTotalIndices() / 3) * inst;
    tris += n;
    const label = inst > 1 ? `${m.name} x${inst}` : m.name;
    console.log(`   ${label.padEnd(26)} ${n.toFixed(0).padStart(7)} Dreiecke`);
  }
  console.log(`Dreiecke gesamt: ${tris.toFixed(0)}  (Budget 400.000 laut docs/perf.md)`);

  // Einmal die Runde abfahren und sehen, wohin die Kamera kommt.
  const dt = 1 / 60, v = 3.33;
  let maxRate = 0, prev = camera.rotation.y;
  const xs = [], zs = [];
  for (let d = 0; d < world.lapLengthM; d += v * dt) {
    world.update(d, dt);
    let dy = camera.rotation.y - prev;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    maxRate = Math.max(maxRate, Math.abs(dy) / dt * 180 / Math.PI);
    prev = camera.rotation.y;
    xs.push(camera.position.x); zs.push(camera.position.z);
  }
  console.log(`Kamera  : x ${Math.min(...xs).toFixed(0)}..${Math.max(...xs).toFixed(0)} m,  z ${Math.min(...zs).toFixed(0)}..${Math.max(...zs).toFixed(0)} m`);
  console.log(`Gierrate: hoechstens ${maxRate.toFixed(1)} Grad/s bei 12 km/h (Grenze 45)`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally { await server.close(); }
