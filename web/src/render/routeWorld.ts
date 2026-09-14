import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  StandardMaterial,
  Texture,
  UniversalCamera,
  Vector2,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { CM_PER_M, type RouteAreaKind, type RouteFile } from "../core/route/types";
import { RoutePath, wrapPi, type RouteSample } from "../core/route/path";
import { buildScenery } from "./routeScenery";
import type { World, WorldPose } from "./world";

/**
 * Eine echte, aus OpenStreetMap abgeleitete Rundstrecke.
 *
 * Fuer diese erste Fassung wird die GANZE Runde beim Laden gebaut, nicht
 * gestreamt. docs/perf.md haelt fest, dass Geometrie nicht der Flaschenhals
 * ist (11 Draw Calls und 295k Dreiecke lagen weit im Budget, die Kosten
 * lagen bei Fillrate und Post-Processing) - und der Kurpark kostet
 * insgesamt rund 5 Draw Calls und unter 10.000 Dreiecke. Kachel-Bauspitzen
 * sind nach dem Kurvenruck das zweitgroesste Risiko; die umgeht man so
 * strukturell statt sie zu verwalten.
 */

/** Blickpunkt vor der Kamera. Der Sehnenwinkel ueber diese Strecke IST
 *  bereits der Mittelwert der Tangenten darueber - der Vorausblick ist also
 *  gratis ein Tiefpass, und einer, der die Drehung leicht vorwegnimmt statt
 *  sie zu verzoegern. Bewusst NICHT tempoabhaengig: sonst dreht sich das
 *  Bild, sobald man mitten in der Kurve das Tempo aendert. */
const LOOKAHEAD_M = 8;

/** Obergrenze der Gierrate. docs/PLAN.md §8 verlangt fuer Kamerabewegung
 *  einen Regler mit schwacher Vorgabe; dies ist der Startwert, der dort
 *  hingehoert. NICHT gemessen - muss auf dem Band kalibriert werden. */
const MAX_YAW_RATE_DEG_PER_S = 45;
const YAW_GAIN = 4; // 1/s, Zeitkonstante rund 250 ms

const EYE_HEIGHT_M = 1.7;

/** Reale Kantenlaenge einer Textur-Kachel. Derselbe Wert, auf den
 *  render/track.ts das Poly-Haven-Kopfsteinpflaster kalibriert hat. */
const TEXTURE_TILE_M = 1.2;

/**
 * Die drei farbigen Punktlichter aus docs/PLAN.md §2. Auf der geraden
 * Strecke sitzen sie fest auf Segmenten und wandern beim Recyceln mit
 * (render/track.ts); eine Route hat keine Segmente, also wandern sie hier
 * mit der Bogenlaenge. Es bleiben DREI - das in docs/perf.md gemessene
 * Lichtbudget gilt unveraendert, unabhaengig von der Streckenlaenge.
 */
const MOOD_LIGHTS: { color: Color3; offsetM: number }[] = [
  { color: new Color3(1, 0.25, 0.2), offsetM: 18 }, // Notbeleuchtung
  { color: new Color3(0.2, 0.6, 1), offsetM: 46 }, // Neonreste
  { color: new Color3(0.3, 1, 0.4), offsetM: 74 }, // Tonnenfeuer
];

const AREA_COLORS: Record<RouteAreaKind, Color3> = {
  water: new Color3(0.04, 0.09, 0.16),
  grass: new Color3(0.05, 0.09, 0.05),
  wood: new Color3(0.03, 0.07, 0.04),
  scrub: new Color3(0.05, 0.08, 0.05),
  garden: new Color3(0.05, 0.09, 0.06),
  playground: new Color3(0.1, 0.07, 0.05),
  pitch: new Color3(0.05, 0.1, 0.06),
  pedestrian: new Color3(0.08, 0.08, 0.09),
  parking: new Color3(0.07, 0.07, 0.08),
  cemetery: new Color3(0.05, 0.07, 0.05),
};

export class RouteWorld implements World {
  readonly name: string;
  readonly lapLengthM: number;
  readonly pose: WorldPose = { x: 0, z: 0, headingRad: 0 };
  yawRateDegPerS = 0;

  private yaw = 0;
  private readonly sample: RouteSample = { x: 0, z: 0, headingRad: 0, curvature: 0 };
  private readonly ahead: RouteSample = { x: 0, z: 0, headingRad: 0, curvature: 0 };
  private readonly meshes: Mesh[] = [];
  private readonly lights: PointLight[] = [];

  private constructor(
    private readonly path: RoutePath,
    private readonly camera: UniversalCamera,
    file: RouteFile,
  ) {
    this.name = file.name;
    this.lapLengthM = path.lapLengthM;
    // Ohne diesen Startwert schwenkt die Kamera in der ersten Sekunde aus
    // der Nullrichtung in die Streckenrichtung - ein Ruck beim Losgehen.
    this.yaw = path.sampleAt(0, this.sample).headingRad;
  }

  static create(scene: Scene, camera: UniversalCamera, file: RouteFile): RouteWorld {
    const path = RoutePath.fromFile(file);
    const world = new RouteWorld(path, camera, file);
    // Kamera SOFORT auf den Streckenanfang stellen. Ohne das steht sie im
    // ersten Bild noch auf der Ausgangsdrehung und springt dann auf die
    // Streckenrichtung - die Ratenbegrenzung unten greift nur auf `yaw`,
    // nicht auf eine Kamera, die nie gesetzt wurde. Ein Test misst das.
    world.applyPose();
    // Reihenfolge von unten nach oben: Boden, Flaechen, Fahrbahn, Aufbauten.
    const scenery = buildScenery(scene, path, file);
    world.meshes.push(...scenery.meshes);
    world.meshes.push(...buildAreas(scene, file));
    world.meshes.push(buildRoad(scene, path, file));
    const buildings = buildBuildings(scene, file);
    if (buildings) world.meshes.push(buildings);
    console.info(
      `[route] ${file.name}: ${scenery.treeCount} Baeume, ${scenery.lampCount} Laternen, ` +
        `${file.buildings.length} Gebaeude, ${file.areas.length} Flaechen`,
    );
    for (const spec of MOOD_LIGHTS) {
      const light = new PointLight(`route-mood-${spec.offsetM}`, new Vector3(0, 2.2, 0), scene);
      light.diffuse = spec.color;
      light.intensity = 0.7;
      light.range = 16;
      world.lights.push(light);
    }
    world.update(0, 0);
    return world;
  }

  update(distanceM: number, dt: number): void {
    const here = this.path.sampleAt(distanceM, this.sample);
    const ahead = this.path.sampleAt(distanceM + LOOKAHEAD_M, this.ahead);

    this.camera.position.set(here.x, EYE_HEIGHT_M, here.z);

    const targetYaw = Math.atan2(ahead.x - here.x, ahead.z - here.z);
    const error = wrapPi(targetYaw - this.yaw);
    const maxRate = (MAX_YAW_RATE_DEG_PER_S * Math.PI) / 180;
    const rate = Math.max(-maxRate, Math.min(maxRate, error * YAW_GAIN));
    this.yaw = wrapPi(this.yaw + rate * dt);
    // Nur Gierung. Kein Roll und kein zusaetzlicher Pitch - Roll ist die
    // mit Abstand uebelste Achse in der Ich-Perspektive.
    this.camera.rotation.set(0, this.yaw, 0);

    // Lichter voraus mitfuehren. Sie sollen den Weg VOR dem Spieler zeigen,
    // nicht seinen Ruecken beleuchten.
    for (let i = 0; i < this.lights.length; i++) {
      const at = this.path.sampleAt(distanceM + MOOD_LIGHTS[i].offsetM, this.ahead);
      this.lights[i].position.set(at.x, 2.2, at.z);
    }

    this.yawRateDegPerS = (Math.abs(rate) * 180) / Math.PI;
    this.pose.x = here.x;
    this.pose.z = here.z;
    this.pose.headingRad = this.yaw;
  }

  /** Kamera auf den aktuellen Zustand setzen, ohne zu integrieren. */
  private applyPose(): void {
    const here = this.path.sampleAt(0, this.sample);
    this.camera.position.set(here.x, EYE_HEIGHT_M, here.z);
    this.camera.rotation.set(0, this.yaw, 0);
    this.pose.x = here.x;
    this.pose.z = here.z;
    this.pose.headingRad = this.yaw;
  }

  poseAt(distanceM: number, out?: WorldPose): WorldPose {
    const target = out ?? { x: 0, z: 0, headingRad: 0 };
    const s = this.path.sampleAt(distanceM);
    target.x = s.x;
    target.z = s.z;
    target.headingRad = s.headingRad;
    return target;
  }

  /** Runde (0-basiert) und Position innerhalb der Runde. */
  lapAt(distanceM: number): number {
    return this.path.lapAt(distanceM);
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.dispose();
    for (const light of this.lights) light.dispose();
    this.meshes.length = 0;
    this.lights.length = 0;
  }
}

/**
 * Fahrbahn als Ribbon, nicht als ExtrudeShape: nur Ribbon nimmt explizite
 * uvs entgegen. Ohne die normiert Babylon auf 0..1 ueber die gesamte
 * Bandlaenge - das Kopfsteinpflaster wuerde sich ueber 1090 m strecken.
 *
 * Die Textur laeuft stattdessen ueber die BOGENLAENGE, und zwar je Rand
 * ueber dessen eigene: in einer Kurve ist der Innenrand kuerzer als die
 * Achse, und nimmt man fuer beide dieselbe Laenge, staucht die Textur innen
 * sichtbar.
 */
function buildRoad(scene: Scene, path: RoutePath, file: RouteFile): Mesh {
  const widthM = file.axis.widthCm[0] / CM_PER_M;
  const half = widthM / 2;
  const step = 1.0;
  const count = Math.max(8, Math.round(path.lapLengthM / step));
  const realStep = path.lapLengthM / count;

  const left: Vector3[] = [];
  const right: Vector3[] = [];
  const leftUv: Vector2[] = [];
  const rightUv: Vector2[] = [];
  let leftRun = 0;
  let rightRun = 0;
  const s = { x: 0, z: 0, headingRad: 0, curvature: 0 };

  // count + 1 Stuetzstellen: die letzte wiederholt die erste, damit das Band
  // an der Naht ohne Riss schliesst.
  for (let i = 0; i <= count; i++) {
    path.sampleAt(i * realStep, s);
    const rx = Math.cos(s.headingRad);
    const rz = -Math.sin(s.headingRad);
    const lp = new Vector3(s.x - rx * half, 0, s.z - rz * half);
    const rp = new Vector3(s.x + rx * half, 0, s.z + rz * half);
    if (i > 0) {
      leftRun += Vector3.Distance(left[i - 1], lp);
      rightRun += Vector3.Distance(right[i - 1], rp);
    }
    left.push(lp);
    right.push(rp);
    leftUv.push(new Vector2(0, leftRun / TEXTURE_TILE_M));
    rightUv.push(new Vector2(widthM / TEXTURE_TILE_M, rightRun / TEXTURE_TILE_M));
  }

  const road = MeshBuilder.CreateRibbon(
    "route-road",
    { pathArray: [left, right], uvs: [...leftUv, ...rightUv], sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  road.material = createRoadMaterial(scene);
  road.receiveShadows = true;
  return road;
}

function createRoadMaterial(scene: Scene): PBRMaterial {
  const base = "/assets/textures/square_cobblestone/";
  const material = new PBRMaterial("routeRoadMat", scene);
  material.albedoTexture = new Texture(`${base}diffuse_1k.jpg`, scene);
  material.bumpTexture = new Texture(`${base}normal_1k.jpg`, scene);
  material.metallicTexture = new Texture(`${base}arm_1k.jpg`, scene);
  material.useAmbientOcclusionFromMetallicTextureRed = true;
  material.useRoughnessFromMetallicTextureGreen = true;
  material.useMetallnessFromMetallicTextureBlue = true;
  material.metallic = 0;
  material.roughness = 0.6; // dezent nasser Glanz, wie docs/PLAN.md §2
  // uScale/vScale bleiben 1: die Skalierung steckt in den uvs oben. Beides
  // zu setzen wuerde doppelt skalieren.
  return material;
}

/**
 * Gebaeude als Wandstreifen. Kein Dach und kein earcut noetig: aus 1,7 m
 * Augenhoehe im Nachtnebel sieht man nie ein Dach, und eine Wand ist zwei
 * Dreiecke pro Umrisskante. @babylonjs/core bringt earcut ohnehin nicht mit
 * (siehe docs/geodata.md) - fuer die Flaechen kommen die Dreiecke deshalb
 * fertig aus der Bauzeit.
 *
 * Alle Gebaeude landen in EINER VertexData: ein Draw Call statt siebzig.
 */
function buildBuildings(scene: Scene, file: RouteFile): Mesh | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const building of file.buildings) {
    const ring = toPoints(building.outline);
    if (ring.length < 3) continue;
    const h = building.heightM;
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      const nx = dz / len;
      const nz = -dx / len;
      const u0 = run / 3;
      const u1 = (run + len) / 3;
      run += len;

      const base = positions.length / 3;
      positions.push(a.x, 0, a.z, b.x, 0, b.z, b.x, h, b.z, a.x, h, a.z);
      for (let k = 0; k < 4; k++) normals.push(nx, 0, nz);
      // Fensterraster im Weltmassstab: eine Kachel je 3 m, unabhaengig von
      // der Groesse des Gebaeudes.
      uvs.push(u0, 0, u1, 0, u1, h / 3, u0, h / 3);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (indices.length === 0) return null;

  const mesh = new Mesh("route-buildings", scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh);

  const material = new StandardMaterial("routeBuildingMat", scene);
  material.diffuseColor = new Color3(0.08, 0.08, 0.095);
  material.specularColor = Color3.Black();
  material.backFaceCulling = false; // OSM-Umrisse sind uneinheitlich gewickelt
  mesh.material = material;
  return mesh;
}

/**
 * Flaechen (Wiese, Wasser, Wald) als flache Polygone. Die Dreiecksindizes
 * kommen fertig aus der Streckendatei, siehe Docstring oben.
 *
 * Leicht UNTER der Fahrbahn, damit sie dort, wo sie sich ueberlappen, nicht
 * mit ihr um dieselben Pixel streiten.
 */
function buildAreas(scene: Scene, file: RouteFile): Mesh[] {
  const byKind = new Map<RouteAreaKind, { positions: number[]; indices: number[] }>();
  for (const area of file.areas) {
    const ring = toPoints(area.outline);
    if (ring.length < 3 || area.triangles.length === 0) continue;
    let bucket = byKind.get(area.kind);
    if (!bucket) {
      bucket = { positions: [], indices: [] };
      byKind.set(area.kind, bucket);
    }
    const base = bucket.positions.length / 3;
    for (const p of ring) bucket.positions.push(p.x, -0.05, p.z);
    for (const idx of area.triangles) bucket.indices.push(base + idx);
  }

  const meshes: Mesh[] = [];
  for (const [kind, bucket] of byKind) {
    const mesh = new Mesh(`route-area-${kind}`, scene);
    const data = new VertexData();
    data.positions = bucket.positions;
    data.indices = bucket.indices;
    data.normals = [];
    VertexData.ComputeNormals(bucket.positions, bucket.indices, data.normals);
    data.applyToMesh(mesh);
    const material = new StandardMaterial(`routeAreaMat-${kind}`, scene);
    material.diffuseColor = AREA_COLORS[kind];
    material.specularColor = Color3.Black();
    material.backFaceCulling = false;
    mesh.material = material;
    meshes.push(mesh);
  }
  return meshes;
}

function toPoints(flatCm: readonly number[]): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < flatCm.length; i += 2) {
    out.push({ x: flatCm[i] / CM_PER_M, z: flatCm[i + 1] / CM_PER_M });
  }
  return out;
}
