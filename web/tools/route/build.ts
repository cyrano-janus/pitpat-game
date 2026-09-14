import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { validateRouteFile } from "../../src/core/route/validate";
import type {
  RouteArea,
  RouteAreaKind,
  RouteBuilding,
  RouteFile,
  RouteIndexEntry,
  RouteLandmark,
  LandmarkKind,
  BuildingHeightSource,
} from "../../src/core/route/types";
import { makeProjection, simplifyRing, triangulate, type Pt } from "./geo";
import { overpassQuery, sceneryQuery, wayQuery, type OverpassElement } from "./overpass";
import { stitch, type RouteSegmentSpec } from "./stitch";

/**
 * Baut aus einer Streckenspezifikation eine fertige Streckendatei.
 *
 *   node tools/run.mjs tools/route/build.ts --spec tools/route/routes/x.route.json
 *
 * Die Datei wird vor dem Schreiben mit demselben Validator geprueft, den das
 * Spiel beim Laden benutzt (src/core/route/validate.ts). Damit koennen
 * "was das Werkzeug erzeugt" und "was das Spiel verlangt" nicht
 * auseinanderlaufen - dieselbe Idee wie die gemeinsamen Decoder-Fixtures in
 * docs/PLAN.md §6.
 */

const TOOL_VERSION = "0.1.0";
const CM = 100;
const METRES_PER_LEVEL = 3.0; // unsere Annahme, kein OSM-Datum - siehe docs/geodata.md

interface RouteSpec {
  id: string;
  name: string;
  anchor: { lat: number; lon: number };
  bbox: [number, number, number, number];
  segments: RouteSegmentSpec[];
  expectedLengthM: number;
  lengthToleranceM: number;
  sceneryRadiusM: number;
  simplify: { routeEpsilonM: number; buildingEpsilonM: number; areaEpsilonM: number };
  laneWidthM: number;
  buildingHeightDefaultsM: Record<string, number>;
}

const HOUSE = new Set(["house", "detached", "residential", "apartments", "terrace", "semidetached_house"]);
const CIVIC = new Set(["civic", "public", "commercial", "retail", "hotel", "hospital", "office", "school"]);
const CHURCH = new Set(["church", "chapel", "cathedral"]);
const SHED = new Set(["garage", "garages", "shed", "hut", "kiosk", "roof", "service", "carport"]);

function buildingKind(value: string): "house" | "civic" | "church" | "shed" | "other" {
  if (HOUSE.has(value)) return "house";
  if (CIVIC.has(value)) return "civic";
  if (CHURCH.has(value)) return "church";
  if (SHED.has(value)) return "shed";
  return "other";
}

/** Laengenangabe aus OSM. Fuss-Notation und Bereiche werden VERWORFEN statt
 *  geraten - eine falsch geratene Hoehe ist schlimmer als eine geschaetzte,
 *  weil sie als Datum durchgeht. */
function parseHeight(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(",", ".").replace(/\s*m$/i, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 && value < 300 ? value : null;
}

function parseLevels(raw: string | undefined): number | null {
  if (!raw) return null;
  if (!/^\d+(\.\d+)?$/.test(raw.trim())) return null; // "3;4" faellt durch - Absicht
  const value = Number(raw.trim());
  return value > 0 && value < 100 ? value : null;
}

/** Deterministische Streuung aus der OSM-ID. Ausdruecklich kein
 *  Math.random(): dieselbe Datei muss bei jedem Bau dieselbe Welt ergeben -
 *  render/track.ts macht das mit (i * 37) % (2pi) schon richtig vor. */
function jitter(osmId: number, fraction: number): number {
  let h = osmId >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h = (h ^ (h >>> 16)) >>> 0;
  return 1 + (h / 4294967296 - 0.5) * 2 * fraction;
}

function heightFor(
  tags: Record<string, string>,
  osmId: number,
  defaults: Record<string, number>,
): { heightM: number; source: BuildingHeightSource } {
  const explicit = parseHeight(tags.height);
  if (explicit !== null) return { heightM: explicit, source: "height" };
  const levels = parseLevels(tags["building:levels"]);
  if (levels !== null) return { heightM: levels * METRES_PER_LEVEL, source: "levels" };
  const base = defaults[buildingKind(tags.building ?? "yes")] ?? defaults.other ?? 9;
  return { heightM: base * jitter(osmId, 0.15), source: "default" };
}

const AREA_KINDS: [string, string, RouteAreaKind][] = [
  ["natural", "water", "water"],
  ["natural", "wood", "wood"],
  ["natural", "scrub", "scrub"],
  ["natural", "grassland", "grass"],
  ["landuse", "grass", "grass"],
  ["landuse", "meadow", "grass"],
  ["landuse", "village_green", "grass"],
  ["landuse", "forest", "wood"],
  ["landuse", "cemetery", "cemetery"],
  ["landuse", "recreation_ground", "grass"],
  ["leisure", "park", "grass"],
  ["leisure", "garden", "garden"],
  ["leisure", "playground", "playground"],
  ["leisure", "pitch", "pitch"],
  ["leisure", "dog_park", "grass"],
  ["amenity", "parking", "parking"],
];

function areaKind(tags: Record<string, string>): RouteAreaKind | null {
  for (const [key, value, kind] of AREA_KINDS) if (tags[key] === value) return kind;
  return null;
}

const ANNOUNCEABLE: Set<LandmarkKind> = new Set(["building", "fountain", "monument", "artwork", "water", "playground"]);

function landmarkKind(tags: Record<string, string>): LandmarkKind {
  if (tags.amenity === "fountain") return "fountain";
  if (tags.leisure === "playground") return "playground";
  if (tags.historic === "monument" || tags.historic === "memorial") return "monument";
  if (tags.tourism === "artwork") return "artwork";
  if (tags.natural === "water") return "water";
  if (tags.building) return "building";
  return "other";
}

/** Bogenlaenge der naechsten Stelle auf dem geschlossenen Ring, dazu der
 *  seitliche Abstand mit Vorzeichen (negativ = links der Laufrichtung). */
function nearestOnRing(ring: readonly Pt[], cum: readonly number[], p: Pt): { sM: number; lateralM: number } {
  let best = Infinity;
  let bestS = 0;
  let bestSign = 1;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
    const qx = a.x + t * dx;
    const qz = a.z + t * dz;
    const d = Math.hypot(p.x - qx, p.z - qz);
    if (d < best) {
      best = d;
      bestS = cum[i] + t * Math.sqrt(l2);
      bestSign = Math.sign(dx * (p.z - a.z) - dz * (p.x - a.x)) || 1;
    }
  }
  return { sM: bestS, lateralM: best * bestSign };
}

function toRing(points: readonly Pt[]): number[] {
  const out: number[] = [];
  for (const p of points) out.push(Math.round(p.x * CM), Math.round(p.z * CM));
  return out;
}

function centroid(points: readonly Pt[]): Pt {
  let x = 0;
  let z = 0;
  for (const p of points) {
    x += p.x;
    z += p.z;
  }
  return { x: x / points.length, z: z / points.length };
}

/**
 * Naechste Annaeherung eines ganzen Umrisses an die Achse.
 *
 * NICHT der Schwerpunkt: der Teich am Warmen Damm hat 86 Punkte, und sein
 * Schwerpunkt liegt 314 m von der Strecke entfernt, waehrend sein Ufer sie
 * fast beruehrt. Mit dem Schwerpunkt als Massstab fiel er aus der Kulisse -
 * und die Parkwiese beinahe mit. Fuer kleine Gebaeude macht es keinen
 * Unterschied, fuer grosse Flaechen den ganzen.
 */
function nearestOfOutline(
  axis: readonly Pt[],
  cum: readonly number[],
  ring: readonly Pt[],
): { sM: number; lateralM: number } {
  let best = { sM: 0, lateralM: Infinity };
  for (const p of ring) {
    const hit = nearestOnRing(axis, cum, p);
    if (Math.abs(hit.lateralM) < Math.abs(best.lateralM)) best = hit;
  }
  return best;
}

export async function main(args: string[]): Promise<number> {
  const specPath = valueOf(args, "--spec");
  if (!specPath) {
    process.stderr.write("Aufruf: build.ts --spec <datei.route.json> [--out <datei.json>] [--offline] [--dry-run]\n");
    return 2;
  }
  const offline = args.includes("--offline");
  const dryRun = args.includes("--dry-run");
  const spec = JSON.parse(readFileSync(specPath, "utf-8")) as RouteSpec;
  const outPath = valueOf(args, "--out") ?? join("public/routes", `${spec.id}.json`);

  const log = (s: string) => process.stdout.write(s + "\n");
  log(`Strecke "${spec.name}" (${spec.id})`);

  // --- 1. Die Achse -------------------------------------------------------
  const wayIds = [...new Set(spec.segments.map((s) => s.way))];
  const waysResult = await overpassQuery(wayQuery(wayIds), { offline });
  const ways = new Map<number, OverpassElement>();
  for (const e of waysResult.elements) if (e.type === "way") ways.set(e.id, e);
  log(`  ${ways.size} Wege geladen${waysResult.fromCache ? " (Cache)" : ""}, Datenstand ${waysResult.timestamp}`);

  const stitched = stitch(spec.segments, ways);
  const proj = makeProjection(spec.anchor.lat, spec.anchor.lon);
  const rawAxis: Pt[] = stitched.points.map((p) => proj.toLocal(p.lat, p.lon));

  // Erst vereinfachen, DANN Bogenlaenge rechnen: andersherum liefe die
  // Spielerposition schleichend gegen die tatsaechliche Geometrie.
  const simplified = simplifyRing(rawAxis, spec.simplify.routeEpsilonM);
  // Den Rundenschluss auf die geradeste Stelle drehen. Der Startpunkt einer
  // Schleife ist beliebig, aber genau dort trifft im Spiel das Ende der
  // Runde auf ihren Anfang - liegt er in einer Ecke, knickt die Kamera bei
  // JEDEM Rundenwechsel um. Ein Ring laesst sich frei rotieren: das kostet
  // nichts, und die Geometrie bleibt Punkt fuer Punkt dieselbe.
  const { ring: axis, seamTurnDeg, shiftedBy } = rotateToStraightestSeam(simplified);
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < axis.length; i++) {
    const j = (i + 1) % axis.length;
    total += Math.hypot(axis[j].x - axis[i].x, axis[j].z - axis[i].z);
    if (i < axis.length - 1) cum.push(total);
  }
  log(`  Achse: ${rawAxis.length} -> ${axis.length} Punkte, ${total.toFixed(1)} m`);
  log(
    `  Nahtwinkel: ${stitched.seamTurnAngleDeg.toFixed(1)} Grad an der Spec-Naht, ` +
      `${seamTurnDeg.toFixed(1)} Grad nach Drehung um ${shiftedBy} Punkte`,
  );
  if (seamTurnDeg > 20) {
    log(`  ACHTUNG: ueber 20 Grad - die Kamera knickt bei JEDEM Rundenwechsel sichtbar um.`);
  }

  const deviation = Math.abs(total - spec.expectedLengthM);
  if (deviation > spec.lengthToleranceM) {
    throw new Error(
      `Laenge ${total.toFixed(1)} m weicht um ${deviation.toFixed(1)} m von den erwarteten ` +
        `${spec.expectedLengthM} m ab (Toleranz ${spec.lengthToleranceM} m). Stimmt die Abschnittsliste?`,
    );
  }

  let signedArea = 0;
  for (let i = 0; i < axis.length; i++) {
    const j = (i + 1) % axis.length;
    signedArea += axis[i].x * axis[j].z - axis[j].x * axis[i].z;
  }
  signedArea /= 2;

  // --- 2. Die Kulisse -----------------------------------------------------
  const pad = spec.sceneryRadiusM;
  const bbox: [number, number, number, number] = [
    spec.bbox[0] - pad / proj.mPerDegLat,
    spec.bbox[1] - pad / proj.mPerDegLon,
    spec.bbox[2] + pad / proj.mPerDegLat,
    spec.bbox[3] + pad / proj.mPerDegLon,
  ];
  const scenery = await overpassQuery(sceneryQuery(bbox), { offline });
  log(`  ${scenery.elements.length} Kulissen-Elemente geladen${scenery.fromCache ? " (Cache)" : ""}`);

  const buildings: RouteBuilding[] = [];
  const areas: RouteArea[] = [];
  const landmarks: RouteLandmark[] = [];
  let withoutHeight = 0;
  let skipped = 0;

  for (const e of scenery.elements) {
    const tags = e.tags ?? {};

    if (e.type === "node" && tags.name && e.lat !== undefined && e.lon !== undefined) {
      pushLandmark(landmarks, tags.name, landmarkKind(tags), proj.toLocal(e.lat, e.lon), e.id, "node", axis, cum, total, pad);
      continue;
    }
    if (e.type !== "way" || !e.geometry || e.geometry.length < 4) continue;

    const ring = e.geometry.map((g) => proj.toLocal(g.lat, g.lon));
    ring.pop(); // OSM wiederholt den Anfangspunkt; unser Format schliesst implizit
    const mid = centroid(ring);
    const near = nearestOfOutline(axis, cum, ring);
    if (Math.abs(near.lateralM) > pad) continue; // zu weit weg, im Nebel unsichtbar

    if (tags.building) {
      const simple = simplifyRing(ring, spec.simplify.buildingEpsilonM);
      if (simple.length < 3) continue;
      const h = heightFor(tags, e.id, spec.buildingHeightDefaultsM);
      if (h.source === "default") withoutHeight++;
      buildings.push({
        osmId: e.id,
        ...(tags.name ? { name: tags.name } : {}),
        outline: toRing(simple),
        heightM: Math.round(h.heightM * 100) / 100,
        heightSource: h.source,
        nearestSM: round3(near.sM),
        distanceToRouteM: round3(Math.abs(near.lateralM)),
      });
      if (tags.name) {
        pushLandmark(landmarks, tags.name, landmarkKind(tags), mid, e.id, "way", axis, cum, total, pad);
      }
      continue;
    }

    const kind = areaKind(tags);
    if (!kind) continue;
    const simple = simplifyRing(ring, spec.simplify.areaEpsilonM);
    if (simple.length < 3) continue;
    const tri = triangulate(simple);
    if (tri.length === 0) {
      skipped++; // entartetes oder sich selbst schneidendes Polygon
      continue;
    }
    areas.push({
      osmId: e.id,
      ...(tags.name ? { name: tags.name } : {}),
      kind,
      outline: toRing(simple),
      triangles: tri,
      nearestSM: round3(near.sM),
      distanceToRouteM: round3(Math.abs(near.lateralM)),
    });
  }

  buildings.sort((a, b) => a.nearestSM - b.nearestSM || a.osmId - b.osmId);
  areas.sort((a, b) => a.nearestSM - b.nearestSM || a.osmId - b.osmId);
  landmarks.sort((a, b) => a.sM - b.sM || a.osmId - b.osmId);

  log(`  Gebaeude ${buildings.length}, Flaechen ${areas.length} (${skipped} uebersprungen), Landmarken ${landmarks.length}`);
  if (buildings.length > 0) {
    const pct = ((withoutHeight / buildings.length) * 100).toFixed(0);
    log(`  ${withoutHeight} von ${buildings.length} Gebaeuden ohne Hoehenangabe (${pct} %) - geschaetzt.`);
  }

  // --- 3. Schreiben -------------------------------------------------------
  const file: RouteFile = {
    formatVersion: 1,
    id: spec.id,
    name: spec.name,
    attribution: {
      source: "OpenStreetMap",
      licence: "ODbL-1.0",
      text: "© OpenStreetMap-Mitwirkende",
      url: "https://www.openstreetmap.org/copyright",
      extractedAt: new Date().toISOString(),
      overpassEndpoint: "https://overpass-api.de/api/interpreter",
      toolVersion: TOOL_VERSION,
      containsManualGeometry: false,
    },
    anchor: spec.anchor,
    bbox: spec.bbox,
    axis: {
      closed: true,
      totalLengthM: round3(total),
      points: toRing(axis),
      cumulativeCm: cum.map((v) => Math.round(v * CM)),
      signedAreaM2: round3(signedArea),
      widthCm: axis.map(() => Math.round(spec.laneWidthM * CM)),
      sourceWayIds: stitched.wayIds,
    },
    buildings,
    areas,
    landmarks,
    build: {
      osmElementsRead: waysResult.elements.length + scenery.elements.length,
      buildingsWithoutHeightTag: withoutHeight,
      skippedRelations: skipped,
      routeVertexCountRaw: rawAxis.length,
      routeVertexCountSimplified: axis.length,
      simplifyEpsilonM: {
        route: spec.simplify.routeEpsilonM,
        building: spec.simplify.buildingEpsilonM,
        area: spec.simplify.areaEpsilonM,
      },
      seamTurnAngleDeg: round3(seamTurnDeg),
    },
  };

  // Mit demselben Validator pruefen, den das Spiel benutzt. Faellt das
  // durch, wird nichts geschrieben - eine kaputte Datei im Repo faellt sonst
  // erst im Spiel auf.
  validateRouteFile(file, outPath);

  if (dryRun) {
    log(`  --dry-run: nichts geschrieben.`);
    return 0;
  }
  mkdirSync(dirname(outPath), { recursive: true });
  const json = JSON.stringify(file);
  writeFileSync(outPath, json + "\n", "utf-8");
  log(`  geschrieben: ${outPath} (${(json.length / 1024).toFixed(0)} kB)`);

  updateIndex(dirname(outPath), {
    id: spec.id,
    name: spec.name,
    lengthM: round3(total),
    closed: true,
    landmarkCount: landmarks.length,
    bytes: json.length,
    extractedAt: file.attribution.extractedAt,
  });
  log(`  Verzeichnis aktualisiert: ${join(dirname(outPath), "index.json")}`);
  return 0;
}

function pushLandmark(
  into: RouteLandmark[],
  name: string,
  kind: LandmarkKind,
  at: Pt,
  osmId: number,
  osmType: "node" | "way",
  axis: readonly Pt[],
  cum: readonly number[],
  total: number,
  maxLateralM: number,
): void {
  const near = nearestOnRing(axis, cum, at);
  if (Math.abs(near.lateralM) > maxLateralM) return;
  into.push({
    osmId,
    osmType,
    name,
    kind,
    x: Math.round(at.x * CM),
    z: Math.round(at.z * CM),
    sM: Math.min(round3(near.sM), total - 0.001),
    lateralM: round3(near.lateralM),
    signText: name.length <= 24 ? name : undefined,
    // Geeicht an echten Daten: im Kurpark steht "Saeulen und Rest vom
    // Portikus des Alten Kurhauses" (47 Zeichen). Das Werkzeug erfindet
    // keine Ansagen.
    announceable: name.length <= 30 && ANNOUNCEABLE.has(kind),
  });
}

function updateIndex(dir: string, entry: RouteIndexEntry): void {
  const path = join(dir, "index.json");
  const current = existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf-8")) as { formatVersion: 1; routes: RouteIndexEntry[] })
    : { formatVersion: 1 as const, routes: [] as RouteIndexEntry[] };
  const routes = current.routes.filter((r) => r.id !== entry.id);
  routes.push(entry);
  routes.sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(path, JSON.stringify({ formatVersion: 1, routes }, null, 2) + "\n", "utf-8");
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function valueOf(args: readonly string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

/** Richtungswechsel am Punkt i eines geschlossenen Rings, in Grad. */
function turnAngleDegAt(ring: readonly Pt[], i: number): number {
  const n = ring.length;
  const a = ring[(i - 1 + n) % n];
  const b = ring[i];
  const c = ring[(i + 1) % n];
  const inDir = Math.atan2(b.x - a.x, b.z - a.z);
  const outDir = Math.atan2(c.x - b.x, c.z - b.z);
  let d = outDir - inDir;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs((d * 180) / Math.PI);
}

function rotateToStraightestSeam(ring: readonly Pt[]): {
  ring: Pt[];
  seamTurnDeg: number;
  shiftedBy: number;
} {
  let best = Infinity;
  let bestAt = 0;
  for (let i = 0; i < ring.length; i++) {
    const t = turnAngleDegAt(ring, i);
    if (t < best) {
      best = t;
      bestAt = i;
    }
  }
  return { ring: [...ring.slice(bestAt), ...ring.slice(0, bestAt)], seamTurnDeg: best, shiftedBy: bestAt };
}
