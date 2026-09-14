/**
 * Geodaetische Grundlagen des Streckenbaus: Projektion, Vereinfachung,
 * Triangulierung. Reine Funktionen, alle mit Tests - siehe geo.test.ts.
 *
 * Bewusst ohne proj4, @turf/* oder earcut: die drei Verfahren sind zusammen
 * unter 200 Zeilen, und selbst geschrieben sind sie pruefbar, waehrend eine
 * Abhaengigkeit eine Blackbox mit derselben Dateigroesse waere.
 * docs/PLAN.md §5 haelt die Abhaengigkeiten bewusst knapp.
 */

export interface Projection {
  /** lat/lon -> lokale Meter, x = Ost, z = Nord. */
  toLocal(lat: number, lon: number): { x: number; z: number };
  toLatLon(x: number, z: number): { lat: number; lon: number };
  readonly mPerDegLat: number;
  readonly mPerDegLon: number;
}

const WGS84_A = 6378137.0; // grosse Halbachse [m]
const WGS84_E2 = 0.00669437999014; // erste numerische Exzentrizitaet zum Quadrat
const DEG = Math.PI / 180;

/**
 * Lokale ENU-Tangentialebene um einen festen Anker.
 *
 * Meridian- und Querkruemmungsradius werden EINMAL am Anker berechnet und
 * dann konstant gehalten. Das macht die Abbildung linear und exakt umkehrbar.
 * Der dadurch entstehende Fehler waechst mit tan(phi) * dphi und liegt bei
 * 50 Grad Nord in den Ecken eines 2x2-km-Ausschnitts unter 0,3 m - eine
 * Groessenordnung unter der Lagegenauigkeit der OSM-Geometrie selbst.
 *
 * UTM waere in Zone 32 bei Wiesbaden schlechter (rund 0,36 m je Kilometer
 * durch den Massstabsfaktor) und braeuchte eine Reihenentwicklung;
 * Web-Mercator laege ohne Breitenkorrektur 55 % daneben.
 */
export function makeProjection(anchorLat: number, anchorLon: number): Projection {
  const s = Math.sin(anchorLat * DEG);
  const w = 1 - WGS84_E2 * s * s;
  const M = (WGS84_A * (1 - WGS84_E2)) / Math.pow(w, 1.5);
  const N = WGS84_A / Math.sqrt(w);
  const mPerDegLat = M * DEG;
  const mPerDegLon = N * Math.cos(anchorLat * DEG) * DEG;
  return {
    mPerDegLat,
    mPerDegLon,
    toLocal: (lat, lon) => ({ x: (lon - anchorLon) * mPerDegLon, z: (lat - anchorLat) * mPerDegLat }),
    toLatLon: (x, z) => ({ lat: anchorLat + z / mPerDegLat, lon: anchorLon + x / mPerDegLon }),
  };
}

/** Grosskreisdistanz. Nur fuer Tests: die Gegenprobe zur Projektion muss
 *  unabhaengig von ihr gerechnet sein, sonst prueft sie sich selbst. */
export function haversineM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371008.8; // mittlerer Erdradius
  const dLat = (bLat - aLat) * DEG;
  const dLon = (bLon - aLon) * DEG;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * DEG) * Math.cos(bLat * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Pt {
  x: number;
  z: number;
}

/** Abstand von p zur Strecke a-b. */
function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-18) return Math.hypot(p.x - a.x, p.z - a.z);
  let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

/**
 * Douglas-Peucker. Iterativ statt rekursiv, damit eine lange Uferlinie nicht
 * den Aufrufstapel sprengt.
 *
 * Zugesicherte Eigenschaft: JEDER verworfene Punkt liegt hoechstens
 * `epsilonM` von der vereinfachten Linie entfernt. Genau darauf testet
 * geo.test.ts - nicht gegen eine feste Erwartungsliste, die nur die
 * aktuelle Implementierung beschreiben wuerde.
 */
export function simplify(points: readonly Pt[], epsilonM: number): Pt[] {
  const n = points.length;
  if (n < 3 || epsilonM <= 0) return points.slice();
  const keep = new Array<boolean>(n).fill(false);
  keep[0] = true;
  keep[n - 1] = true;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let worst = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = distToSegment(points[i], points[first], points[last]);
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (index !== -1 && worst > epsilonM) {
      keep[index] = true;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Wie simplify, aber fuer geschlossene Ringe: der Ring wird an seinem
 *  entferntesten Punktpaar aufgeschnitten, damit nicht ausgerechnet der
 *  willkuerliche Anfangspunkt als Stuetzpunkt erzwungen wird. */
export function simplifyRing(ring: readonly Pt[], epsilonM: number): Pt[] {
  if (ring.length < 4) return ring.slice();
  const open = [...ring, ring[0]];
  const simplified = simplify(open, epsilonM);
  simplified.pop(); // die Wiederholung des Anfangspunkts wieder entfernen
  return simplified;
}

/** Vorzeichenbehaftete Flaeche eines Rings (Gauss). */
export function ringSignedArea(ring: readonly Pt[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    sum += ring[i].x * ring[j].z - ring[j].x * ring[i].z;
  }
  return sum / 2;
}

/**
 * Ear Clipping: zerlegt ein einfaches Polygon in Dreiecke und liefert
 * Indizes in `ring`.
 *
 * Gebraucht wird das fuer Flaechen (Wasser, Wiese, Wald), die konkav sind.
 * Es laeuft zur BAUZEIT, weil @babylonjs/core kein earcut mitbringt -
 * Meshes/polygonMesh.js benutzt den Bezeichner als freie globale Referenz
 * ohne Import, ein Aufruf ohne Injektion wirft einen ReferenceError.
 * Siehe docs/geodata.md.
 *
 * Loecher (Multipolygone) werden NICHT unterstuetzt; solche Flaechen
 * ueberspringt der Bau und zaehlt sie in build.skippedRelations.
 */
export function triangulate(ring: readonly Pt[]): number[] {
  const n = ring.length;
  if (n < 3) return [];
  // Gegen den Uhrzeigersinn arbeiten, damit die Konvexitaetspruefung ein
  // festes Vorzeichen hat.
  const ccw = ringSignedArea(ring) > 0;
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(ccw ? i : n - 1 - i);

  const out: number[] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i - 1 + idx.length) % idx.length];
      const b = idx[i];
      const c = idx[(i + 1) % idx.length];
      if (!isEar(ring, idx, a, b, c)) continue;
      out.push(a, b, c);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    // Entartetes Polygon (Selbstueberschneidung): abbrechen statt ewig
    // drehen. Der Aufrufer meldet die Flaeche als uebersprungen.
    if (!clipped) return out.length > 0 ? out : [];
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
}

function isEar(ring: readonly Pt[], idx: readonly number[], a: number, b: number, c: number): boolean {
  if (cross(ring[a], ring[b], ring[c]) <= 0) return false; // reflex, kein Ohr
  for (const k of idx) {
    if (k === a || k === b || k === c) continue;
    if (pointInTriangle(ring[k], ring[a], ring[b], ring[c])) return false;
  }
  return true;
}

function pointInTriangle(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  return (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
}
