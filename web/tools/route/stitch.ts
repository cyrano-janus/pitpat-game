import type { OverpassElement } from "./overpass";

/**
 * Aus einer Abschnittsliste einen geschlossenen, geordneten Ring bauen.
 *
 * Warum ABSCHNITTE und nicht ganze Wege: gemessen am Wiesbadener Kurpark
 * werden beim laengsten gefundenen Rundkurs (1091 m) fuenf der zwoelf
 * beteiligten Wege nur TEILWEISE durchlaufen. OSM-Wege sind nicht an
 * Kreuzungen geschnitten, sondern dort, wo es beim Erfassen passte. Wer nur
 * die Way-ID nennt, bekommt zu viel Weg. Siehe docs/geodata.md.
 *
 * Der Gewinn des Verfahrens ist nicht Bequemlichkeit, sondern Pruefbarkeit:
 * verglichen wird ueber ganzzahlige Knoten-IDs, nicht ueber Koordinaten mit
 * Toleranz. Eine falsch sortierte Liste faellt sofort und praezise auf.
 */

export interface RouteSegmentSpec {
  way: number;
  /** Knoten-ID, an der der Abschnitt beginnt. Fehlt sie, der Weganfang. */
  from?: number;
  /** Knoten-ID, an der er endet. Fehlt sie, das Wegende. */
  to?: number;
}

export interface StitchedPoint {
  lat: number;
  lon: number;
  nodeId: number;
  wayId: number;
}

export interface StitchResult {
  points: StitchedPoint[];
  /** Richtungswechsel am Rundenschluss [Grad]. Ueber ~20 Grad knickt die
   *  Kamera bei JEDEM Rundenwechsel sichtbar um - eine Bauzeit-Pruefung,
   *  die einen schwer auffindbaren Laufzeitfehler verhindert. */
  seamTurnAngleDeg: number;
  wayIds: number[];
}

export class StitchError extends Error {}

function wayPath(way: OverpassElement, spec: RouteSegmentSpec): StitchedPoint[] {
  if (!way.nodes || !way.geometry || way.nodes.length !== way.geometry.length) {
    throw new StitchError(`way/${spec.way}: Geometrie und Knotenliste passen nicht zusammen`);
  }
  let a = 0;
  let b = way.nodes.length - 1;
  if (spec.from !== undefined) {
    a = way.nodes.indexOf(spec.from);
    if (a < 0) throw new StitchError(`way/${spec.way}: Knoten ${spec.from} (from) liegt nicht auf diesem Weg`);
  }
  if (spec.to !== undefined) {
    b = way.nodes.indexOf(spec.to);
    if (b < 0) throw new StitchError(`way/${spec.way}: Knoten ${spec.to} (to) liegt nicht auf diesem Weg`);
  }
  if (a === b) throw new StitchError(`way/${spec.way}: from und to sind derselbe Knoten (${spec.from})`);
  const step = a < b ? 1 : -1;
  const out: StitchedPoint[] = [];
  for (let i = a; i !== b + step; i += step) {
    out.push({ lat: way.geometry[i].lat, lon: way.geometry[i].lon, nodeId: way.nodes[i], wayId: way.id });
  }
  return out;
}

export function stitch(specs: readonly RouteSegmentSpec[], ways: Map<number, OverpassElement>): StitchResult {
  if (specs.length === 0) throw new StitchError("Die Streckenliste ist leer");
  const ring: StitchedPoint[] = [];
  const wayIds: number[] = [];

  for (const spec of specs) {
    const way = ways.get(spec.way);
    if (!way) throw new StitchError(`way/${spec.way} steht in der Spec, kam aber nicht aus der Abfrage`);
    let piece = wayPath(way, spec);

    if (ring.length > 0) {
      const tail = ring[ring.length - 1].nodeId;
      if (piece[0].nodeId !== tail) {
        // Ohne from/to darf das Werkzeug den Weg selbst drehen - mit
        // from/to hat der Autor die Richtung festgelegt und ein Nichtpassen
        // ist ein echter Fehler, kein Umdrehfall.
        const flippable = spec.from === undefined && spec.to === undefined;
        if (flippable && piece[piece.length - 1].nodeId === tail) {
          piece = piece.reverse();
        } else {
          throw new StitchError(
            `way/${spec.way} passt nicht an den Vorgaenger way/${ring[ring.length - 1].wayId}: ` +
              `dort endet der Ring bei Knoten ${tail}, hier beginnt er bei ${piece[0].nodeId}` +
              (flippable ? ` (auch umgedreht bei ${piece[piece.length - 1].nodeId})` : ""),
          );
        }
      }
      piece.shift(); // gemeinsamen Knoten nicht doppeln
    }
    ring.push(...piece);
    if (wayIds[wayIds.length - 1] !== spec.way) wayIds.push(spec.way);
  }

  const first = ring[0].nodeId;
  const last = ring[ring.length - 1].nodeId;
  if (first !== last) {
    throw new StitchError(
      `Der Rundkurs schliesst nicht: er beginnt bei Knoten ${first} und endet bei ${last}`,
    );
  }
  ring.pop(); // der Schluss ist implizit, siehe RouteAxis.points

  return { points: ring, seamTurnAngleDeg: seamAngle(ring), wayIds };
}

/** Richtungswechsel zwischen dem letzten und dem ersten Segment. */
function seamAngle(ring: readonly StitchedPoint[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  const inDir = Math.atan2(ring[0].lon - ring[n - 1].lon, ring[0].lat - ring[n - 1].lat);
  const outDir = Math.atan2(ring[1].lon - ring[0].lon, ring[1].lat - ring[0].lat);
  let d = outDir - inDir;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs((d * 180) / Math.PI);
}
