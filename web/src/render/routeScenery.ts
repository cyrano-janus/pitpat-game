import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { CM_PER_M, type RouteArea, type RouteFile } from "../core/route/types";
import type { RoutePath } from "../core/route/path";

/**
 * Die Kulisse einer Route: Boden, Baeume, Laternen.
 *
 * Alles hier ist der Grund, warum eine echte Strecke ueberhaupt nach etwas
 * aussieht. Ohne das laeuft man auf einem 6 m breiten Band durch Schwaerze:
 * die OSM-Gebaeude stehen im Median 122 m seitlich, und nah an der Kamera
 * ist dann nichts, was vorbeizieht - also fehlt jedes Tempogefuehl.
 *
 * Jede Gattung ist EINE Mesh mit Thin Instances. render/scene.ts hat auf
 * der UHD 620 belegt, dass 295.000 Dreiecke so bei 11 Draw Calls laufen -
 * die Menge ist hier nicht das Problem, die Anzahl der Draw Calls waere es.
 */

/** Deterministischer Zufall. Ausdruecklich kein Math.random(): dieselbe
 *  Strecke muss bei jedem Laden dieselbe Welt ergeben, sonst steht der Baum
 *  morgen woanders. render/track.ts macht das mit (i * 37) % (2pi) vor. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ein Baum je so viele Quadratmeter Gruenflaeche. */
const SQM_PER_TREE = 110;
const MAX_TREES = 700;
/** Naeher als das an die Wegachse wird nicht gepflanzt - sonst steht ein
 *  Baum mitten auf dem Weg. Halbe Fahrbahn plus Sicherheitsabstand. */
const TREE_CLEARANCE_M = 4.5;
const LAMP_SPACING_M = 24;

const GREEN_KINDS = new Set(["grass", "wood", "scrub", "garden"]);

export interface Scenery {
  meshes: Mesh[];
  treeCount: number;
  lampCount: number;
}

export function buildScenery(scene: Scene, path: RoutePath, file: RouteFile): Scenery {
  const meshes: Mesh[] = [];
  meshes.push(buildGround(scene, path));
  const trees = buildTrees(scene, path, file);
  meshes.push(...trees.meshes);
  const lamps = buildLamps(scene, path);
  meshes.push(...lamps.meshes);
  return { meshes, treeCount: trees.count, lampCount: lamps.count };
}

/**
 * Eine grosse, dunkle Ebene unter allem. Das ist die billigste und mit
 * Abstand wirksamste Einzelmassnahme: ohne sie endet die Welt an der
 * Bordsteinkante und man laeuft durch ein schwarzes Nichts.
 */
function buildGround(scene: Scene, path: RoutePath): Mesh {
  const b = path.bounds();
  const margin = 260; // etwas mehr als die Sichtweite bei fogDensity 0.018
  const width = b.maxX - b.minX + 2 * margin;
  const depth = b.maxZ - b.minZ + 2 * margin;
  const ground = MeshBuilder.CreateGround("route-ground", { width, height: depth }, scene);
  ground.position.set((b.minX + b.maxX) / 2, -0.12, (b.minZ + b.maxZ) / 2);
  const material = new StandardMaterial("routeGroundMat", scene);
  material.diffuseColor = new Color3(0.035, 0.038, 0.042);
  material.specularColor = Color3.Black();
  ground.material = material;
  return ground;
}

/**
 * Baeume in die Gruenflaechen streuen.
 *
 * Sie kommen NICHT aus OSM: im Kurpark sind ganze drei Baeume erfasst,
 * obwohl der Park voll davon ist. Gestreut wird deshalb selbst - in die
 * Dreiecke, die das Bauzeit-Werkzeug ohnehin fuer die Flaechen mitliefert.
 * Damit stehen sie garantiert innerhalb der Wiese und nicht daneben.
 */
function buildTrees(scene: Scene, path: RoutePath, file: RouteFile): { meshes: Mesh[]; count: number } {
  const spots: { x: number; z: number; scale: number; rotY: number }[] = [];

  for (const area of file.areas) {
    if (!GREEN_KINDS.has(area.kind)) continue;
    const ring = toPoints(area.outline);
    const tris = trianglesOf(area, ring);
    const totalArea = tris.reduce((sum, t) => sum + t.area, 0);
    if (totalArea <= 0) continue;
    const wanted = Math.min(Math.floor(totalArea / SQM_PER_TREE), 400);
    const rand = mulberry32(area.osmId);

    // Flaechengewichtete Auswahl: ohne sie haeufen sich Baeume in den
    // kleinen Dreiecken einer feingliedrigen Uferlinie.
    const cumulative: number[] = [];
    let run = 0;
    for (const t of tris) {
      run += t.area;
      cumulative.push(run);
    }

    for (let i = 0; i < wanted && spots.length < MAX_TREES; i++) {
      const target = rand() * totalArea;
      let pick = cumulative.findIndex((v) => v >= target);
      if (pick < 0) pick = tris.length - 1;
      const t = tris[pick];
      // Gleichverteilt im Dreieck (Wurzel, sonst haeuft es sich in einer Ecke)
      let u = rand();
      let v = rand();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      const x = t.a.x + u * (t.b.x - t.a.x) + v * (t.c.x - t.a.x);
      const z = t.a.z + u * (t.b.z - t.a.z) + v * (t.c.z - t.a.z);
      if (tooCloseToRoute(path, x, z, TREE_CLEARANCE_M)) continue;
      spots.push({ x, z, scale: 0.75 + rand() * 0.7, rotY: rand() * Math.PI * 2 });
    }
  }
  if (spots.length === 0) return { meshes: [], count: 0 };

  const trunk = MeshBuilder.CreateCylinder(
    "route-tree-trunk",
    { height: 2.6, diameterTop: 0.24, diameterBottom: 0.38, tessellation: 6 },
    scene,
  );
  trunk.position.y = 1.3;
  trunk.bakeCurrentTransformIntoVertices();
  trunk.material = flatMaterial(scene, "routeTrunkMat", new Color3(0.07, 0.055, 0.045));

  const crown = MeshBuilder.CreateSphere("route-tree-crown", { diameter: 5.2, segments: 3 }, scene);
  crown.scaling.y = 1.25;
  crown.position.y = 4.6;
  crown.bakeCurrentTransformIntoVertices();
  crown.material = flatMaterial(scene, "routeCrownMat", new Color3(0.045, 0.075, 0.05));

  const matrices = new Float32Array(spots.length * 16);
  spots.forEach((s, i) => {
    Matrix.Compose(
      new Vector3(s.scale, s.scale, s.scale),
      Quaternion.RotationAxis(Vector3.Up(), s.rotY),
      new Vector3(s.x, 0, s.z),
    ).copyToArray(matrices, i * 16);
  });
  trunk.thinInstanceSetBuffer("matrix", matrices, 16);
  crown.thinInstanceSetBuffer("matrix", matrices, 16);

  return { meshes: [trunk, crown], count: spots.length };
}

/**
 * Laternen entlang des Weges, abwechselnd links und rechts.
 *
 * Der Kopf ist emissiv und ohne Beleuchtungsrechnung - damit greift ihn der
 * GlowLayer aus gameScene.ts auf, der bisher ins Leere gearbeitet hat, weil
 * auf der Route kein einziges Objekt emissiv war. Die Laternen leuchten also
 * SICHTBAR, ohne ein Lichtbudget zu verbrauchen: die drei echten Punktlichter
 * aus docs/perf.md bleiben unangetastet.
 */
function buildLamps(scene: Scene, path: RoutePath): { meshes: Mesh[]; count: number } {
  const count = Math.max(4, Math.floor(path.lapLengthM / LAMP_SPACING_M));
  const spacing = path.lapLengthM / count;
  const sample = { x: 0, z: 0, headingRad: 0, curvature: 0 };
  const matrices = new Float32Array(count * 16);

  for (let i = 0; i < count; i++) {
    path.sampleAt(i * spacing, sample);
    const side = i % 2 === 0 ? 1 : -1;
    const rx = Math.cos(sample.headingRad);
    const rz = -Math.sin(sample.headingRad);
    const offset = 3.8;
    Matrix.Compose(
      Vector3.One(),
      Quaternion.RotationAxis(Vector3.Up(), sample.headingRad + (side > 0 ? 0 : Math.PI)),
      new Vector3(sample.x + rx * offset * side, 0, sample.z + rz * offset * side),
    ).copyToArray(matrices, i * 16);
  }

  const post = MeshBuilder.CreateCylinder(
    "route-lamp-post",
    { height: 4.2, diameter: 0.16, tessellation: 6 },
    scene,
  );
  post.position.y = 2.1;
  post.bakeCurrentTransformIntoVertices();
  post.material = flatMaterial(scene, "routeLampPostMat", new Color3(0.06, 0.06, 0.07));

  const head = MeshBuilder.CreateSphere("route-lamp-head", { diameter: 0.46, segments: 3 }, scene);
  head.position.y = 4.25;
  head.bakeCurrentTransformIntoVertices();
  const headMaterial = new StandardMaterial("routeLampHeadMat", scene);
  headMaterial.emissiveColor = new Color3(1, 0.82, 0.55); // warmes Natriumlicht
  headMaterial.disableLighting = true;
  head.material = headMaterial;

  post.thinInstanceSetBuffer("matrix", matrices, 16);
  head.thinInstanceSetBuffer("matrix", matrices, 16);
  return { meshes: [post, head], count };
}

function flatMaterial(scene: Scene, name: string, color: Color3): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = color;
  material.specularColor = Color3.Black();
  return material;
}

interface Tri {
  a: { x: number; z: number };
  b: { x: number; z: number };
  c: { x: number; z: number };
  area: number;
}

function trianglesOf(area: RouteArea, ring: { x: number; z: number }[]): Tri[] {
  const out: Tri[] = [];
  for (let i = 0; i + 2 < area.triangles.length; i += 3) {
    const a = ring[area.triangles[i]];
    const b = ring[area.triangles[i + 1]];
    const c = ring[area.triangles[i + 2]];
    if (!a || !b || !c) continue;
    const doubled = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z));
    out.push({ a, b, c, area: doubled / 2 });
  }
  return out;
}

/** Grobe Abstandspruefung gegen die Achse. Es reicht, gegen die
 *  Abtastpunkte zu pruefen: sie liegen einen Meter auseinander. */
function tooCloseToRoute(path: RoutePath, x: number, z: number, clearanceM: number): boolean {
  const step = Math.max(2, path.stepM * 2);
  const sample = { x: 0, z: 0, headingRad: 0, curvature: 0 };
  for (let s = 0; s < path.lapLengthM; s += step) {
    path.sampleAt(s, sample);
    if (Math.hypot(sample.x - x, sample.z - z) < clearanceM) return true;
  }
  return false;
}

function toPoints(flatCm: readonly number[]): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < flatCm.length; i += 2) {
    out.push({ x: flatCm[i] / CM_PER_M, z: flatCm[i + 1] / CM_PER_M });
  }
  return out;
}
