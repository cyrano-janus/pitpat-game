import { makeProjection, type Pt } from "./geo";
import { networkQuery, overpassQuery, type OverpassElement } from "./overpass";
import type { RouteSegmentSpec } from "./stitch";

/**
 * Sucht lange Rundkurse im Wegenetz eines Ausschnitts - als VORSCHLAG,
 * nicht als Entscheidung. Die Streckenfuehrung waehlt ein Mensch und traegt
 * sie in eine Spec ein; das Werkzeug kann sie danach exakt pruefen.
 *
 * Warum nicht die naheliegende Diagnose "Kante entfernen, kuerzesten Weg
 * zwischen ihren Enden suchen": die findet nur Fundamentalzyklen. Am
 * Wiesbadener Kurpark liefert sie hoechstens 508 m, obwohl der Park
 * 520 x 220 m misst und ein Rundkurs von 1091 m existiert. Gesucht werden
 * muessen LANGE Zyklen.
 *
 * Die laengste einfache Schleife zu finden ist NP-hart. Das hier ist eine
 * randomisierte Tiefensuche mit Deckel - das Ergebnis ist eine Untergrenze,
 * kein Optimum, und genau so ist es zu lesen.
 */

export interface LoopCandidate {
  lengthM: number;
  extentM: { x: number; z: number };
  segments: RouteSegmentSpec[];
  wayCount: number;
  /** Wege, die nur teilweise durchlaufen werden. Der Grund, warum die Spec
   *  Abschnitte kennt und nicht nur Way-IDs. */
  partialWays: number;
}

interface Edge {
  a: number;
  b: number;
  lengthM: number;
  wayId: number;
}

/** Deterministischer Zufall: derselbe Ausschnitt muss denselben Vorschlag
 *  ergeben, sonst ist die Ausgabe nicht nachvollziehbar. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export async function suggestLoops(
  bbox: readonly [number, number, number, number],
  anchor: { lat: number; lon: number },
  options: { types?: Set<string>; limit?: number; seed?: number; offline?: boolean } = {},
): Promise<LoopCandidate[]> {
  const types = options.types ?? new Set(["footway", "path", "pedestrian", "service"]);
  const result = await overpassQuery(networkQuery(bbox), { offline: options.offline });
  const proj = makeProjection(anchor.lat, anchor.lon);

  const coord = new Map<number, Pt>();
  const adj = new Map<number, number[]>();
  const edges = new Map<string, Edge>();
  const wayEdgeCount = new Map<number, number>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  for (const way of result.elements as OverpassElement[]) {
    if (way.type !== "way" || !way.nodes || !way.geometry) continue;
    if (!types.has(way.tags?.highway ?? "")) continue;
    for (let i = 0; i < way.nodes.length; i++) {
      const g = way.geometry[i];
      coord.set(way.nodes[i], proj.toLocal(g.lat, g.lon));
    }
    for (let i = 0; i < way.nodes.length - 1; i++) {
      const a = way.nodes[i];
      const b = way.nodes[i + 1];
      if (a === b) continue;
      const key = edgeKey(a, b);
      if (edges.has(key)) continue;
      const pa = coord.get(a)!;
      const pb = coord.get(b)!;
      edges.set(key, { a, b, lengthM: Math.hypot(pb.x - pa.x, pb.z - pa.z), wayId: way.id });
      wayEdgeCount.set(way.id, (wayEdgeCount.get(way.id) ?? 0) + 1);
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a)!.push(b);
      adj.get(b)!.push(a);
    }
  }

  const rand = mulberry32(options.seed ?? 7);
  const starts = [...adj.keys()].filter((n) => (adj.get(n)?.length ?? 0) >= 2);
  const found: LoopCandidate[] = [];
  const seen = new Set<string>();

  const sample = starts.slice();
  for (let i = sample.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [sample[i], sample[j]] = [sample[j], sample[i]];
  }

  for (const start of sample.slice(0, Math.min(150, sample.length))) {
    let steps = 0;
    const stack: { v: number; path: number[]; len: number; seen: Set<number> }[] = [
      { v: start, path: [start], len: 0, seen: new Set([start]) },
    ];
    while (stack.length > 0 && steps++ < 40000) {
      const { v, path, len, seen: visited } = stack.pop()!;
      for (const u of adj.get(v) ?? []) {
        if (u === start && path.length >= 4) {
          const total = len + edges.get(edgeKey(v, u))!.lengthM;
          const key = [...path].sort((a, b) => a - b).join(",");
          if (!seen.has(key)) {
            seen.add(key);
            found.push(toCandidate(path, total, edges, wayEdgeCount, coord, edgeKey));
          }
        } else if (!visited.has(u) && path.length < 220) {
          stack.push({
            v: u,
            path: [...path, u],
            len: len + edges.get(edgeKey(v, u))!.lengthM,
            seen: new Set([...visited, u]),
          });
        }
      }
    }
  }
  found.sort((a, b) => b.lengthM - a.lengthM);
  return found.slice(0, options.limit ?? 5);
}

function toCandidate(
  path: readonly number[],
  lengthM: number,
  edges: Map<string, Edge>,
  wayEdgeCount: Map<number, number>,
  coord: Map<number, Pt>,
  edgeKey: (a: number, b: number) => string,
): LoopCandidate {
  // Knotenfolge in Abschnitte je Weg zerlegen: ein Wegwechsel beendet den
  // laufenden Abschnitt.
  const segments: RouteSegmentSpec[] = [];
  const used = new Map<number, number>();
  let current: RouteSegmentSpec | null = null;
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const edge = edges.get(edgeKey(a, b))!;
    used.set(edge.wayId, (used.get(edge.wayId) ?? 0) + 1);
    if (!current || current.way !== edge.wayId) {
      if (current) segments.push(current);
      current = { way: edge.wayId, from: a, to: b };
    } else {
      current.to = b;
    }
  }
  if (current) segments.push(current);

  let partial = 0;
  for (const [wayId, count] of used) if (count !== wayEdgeCount.get(wayId)) partial++;

  const xs = path.map((n) => coord.get(n)!.x);
  const zs = path.map((n) => coord.get(n)!.z);
  return {
    lengthM,
    extentM: { x: Math.max(...xs) - Math.min(...xs), z: Math.max(...zs) - Math.min(...zs) },
    segments,
    wayCount: used.size,
    partialWays: partial,
  };
}

/** CLI: node tools/run.mjs tools/route/suggest.ts <sued> <west> <nord> <ost> */
export async function main(args: string[]): Promise<number> {
  const [s, w, n, e] = args.slice(0, 4).map(Number);
  if ([s, w, n, e].some((v) => !Number.isFinite(v))) {
    process.stderr.write("Aufruf: suggest.ts <sued> <west> <nord> <ost>\n");
    return 2;
  }
  const anchor = { lat: (s + n) / 2, lon: (w + e) / 2 };
  const loops = await suggestLoops([s, w, n, e], anchor, { offline: args.includes("--offline") });
  process.stdout.write(`Anker: ${anchor.lat.toFixed(5)}, ${anchor.lon.toFixed(5)}\n\n`);
  loops.forEach((c, i) => {
    process.stdout.write(
      `#${i + 1}  ${c.lengthM.toFixed(0)} m  ${c.extentM.x.toFixed(0)} x ${c.extentM.z.toFixed(0)} m  ` +
        `${c.wayCount} Wege (${c.partialWays} nur teilweise), ${c.segments.length} Abschnitte\n`,
    );
  });
  if (loops.length > 0) {
    process.stdout.write(`\nAbschnitte des laengsten Kandidaten:\n`);
    process.stdout.write(JSON.stringify(loops[0].segments, null, 2) + "\n");
  }
  return 0;
}
