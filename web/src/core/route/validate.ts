import { CM_PER_M, type RouteFile, type RouteIndexFile } from "./types";

/**
 * Harte Schemapruefung einer Streckendatei.
 *
 * Warum hart statt tolerant: eine halb gelesene Strecke baut eine Welt, die
 * *fast* stimmt - die Kamera laeuft neben der Fahrbahn, Landmarken liegen
 * auf der falschen Seite, die Rundenlaenge passt nicht zur Geometrie. So
 * etwas faellt erst nach zwanzig Laufminuten auf. Ein Abbruch mit klarer
 * Meldung beim Laden kostet Sekunden.
 *
 * Dieselbe Funktion nutzt der Vertragstest gegen die tatsaechlich gebaute
 * Datei - damit ist das, was das Spiel verlangt, und das, was geprueft
 * wird, dasselbe und kann nicht auseinanderlaufen.
 */
export class RouteFormatError extends Error {
  constructor(source: string, detail: string) {
    super(`Streckendatei "${source}" ist unbrauchbar: ${detail}`);
    this.name = "RouteFormatError";
  }
}

/** Abweichung, die zwischen `totalLengthM` und der nachgerechneten Laenge
 *  toleriert wird. Die Datei ist auf Zentimeter quantisiert, ein exakter
 *  Vergleich waere also selbst bei fehlerfreier Pipeline falsch. */
const LENGTH_TOLERANCE = 0.01; // 1 %

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function validateRouteFile(data: unknown, source: string): RouteFile {
  const fail = (detail: string): never => {
    throw new RouteFormatError(source, detail);
  };
  if (typeof data !== "object" || data === null) return fail("kein Objekt");
  const f = data as Partial<RouteFile>;

  if (f.formatVersion !== 1) return fail(`formatVersion ${String(f.formatVersion)}, erwartet 1`);
  if (typeof f.id !== "string" || f.id.length === 0) return fail("id fehlt");
  if (typeof f.name !== "string" || f.name.length === 0) return fail("name fehlt");

  // Die Namensnennung ist nicht optional - OSM-Daten stehen unter ODbL.
  // Ein Test haelt das fest, damit sie nicht irgendwann still wegfaellt.
  const a = f.attribution;
  if (!a || typeof a !== "object") return fail("attribution fehlt");
  if (a.licence !== "ODbL-1.0") return fail(`attribution.licence ist "${String(a.licence)}"`);
  if (typeof a.text !== "string" || a.text.trim().length === 0) {
    return fail("attribution.text ist leer - die Namensnennung fehlt");
  }

  const axis = f.axis;
  if (!axis || typeof axis !== "object") return fail("axis fehlt");
  if (axis.closed !== true) return fail("axis.closed ist nicht true - nur Rundkurse werden unterstuetzt");
  if (!Array.isArray(axis.points)) return fail("axis.points ist kein Array");
  if (axis.points.length < 6) return fail(`axis.points hat ${axis.points.length / 2} Punkte, mindestens 3 noetig`);
  if (axis.points.length % 2 !== 0) return fail("axis.points hat ungerade Laenge");

  const n = axis.points.length / 2;
  for (let i = 0; i < axis.points.length; i++) {
    const v = axis.points[i];
    if (!isFiniteNumber(v)) return fail(`axis.points[${i}] ist ${String(v)}`);
    // Ganzzahlige Zentimeter sind Teil des Vertrags, nicht nur eine
    // Sparmassnahme: Gleitkomma-Ausgabe schwankt im letzten Bit und macht
    // jeden git diff wertlos.
    if (!Number.isInteger(v)) return fail(`axis.points[${i}] = ${v} ist keine ganze Zahl (Zentimeter erwartet)`);
  }

  if (!Array.isArray(axis.cumulativeCm) || axis.cumulativeCm.length !== n) {
    return fail(`axis.cumulativeCm hat ${axis.cumulativeCm?.length ?? "kein"} Element(e), erwartet ${n}`);
  }
  if (axis.cumulativeCm[0] !== 0) return fail("axis.cumulativeCm[0] ist nicht 0");
  for (let i = 1; i < n; i++) {
    if (!(axis.cumulativeCm[i] > axis.cumulativeCm[i - 1])) {
      return fail(`axis.cumulativeCm ist bei ${i} nicht streng monoton`);
    }
  }

  if (!isFiniteNumber(axis.totalLengthM) || axis.totalLengthM <= 0) {
    return fail(`axis.totalLengthM ist ${String(axis.totalLengthM)}`);
  }
  // Nachrechnen - einschliesslich des impliziten Schlusssegments. Genau
  // dieses Segment vergisst man beim Erzeugen leicht, und der Fehler faellt
  // sonst erst als Rundenversatz im Spiel auf.
  let measured = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    measured += Math.hypot(
      axis.points[2 * j] - axis.points[2 * i],
      axis.points[2 * j + 1] - axis.points[2 * i + 1],
    );
  }
  measured /= CM_PER_M;
  const deviation = Math.abs(measured - axis.totalLengthM) / axis.totalLengthM;
  if (deviation > LENGTH_TOLERANCE) {
    return fail(
      `axis.totalLengthM = ${axis.totalLengthM.toFixed(2)} m, aus den Punkten gerechnet ` +
        `${measured.toFixed(2)} m (${(deviation * 100).toFixed(1)} % Abweichung)`,
    );
  }

  if (!isFiniteNumber(axis.signedAreaM2)) return fail("axis.signedAreaM2 fehlt");
  if (!Array.isArray(axis.widthCm) || axis.widthCm.length !== n) {
    return fail(`axis.widthCm hat nicht ${n} Eintraege`);
  }

  for (const key of ["buildings", "areas", "landmarks"] as const) {
    if (!Array.isArray(f[key])) return fail(`${key} ist kein Array`);
  }

  // Sortierung ist Teil des Vertrags: die Laufzeit streamt mit einem
  // wandernden Indexfenster und wuerde bei unsortierten Daten still
  // Gegenstaende ueberspringen.
  assertSortedByS(f.buildings!.map((b) => b.nearestSM), "buildings", "nearestSM", fail);
  assertSortedByS(f.areas!.map((x) => x.nearestSM), "areas", "nearestSM", fail);
  assertSortedByS(f.landmarks!.map((l) => l.sM), "landmarks", "sM", fail);

  for (let i = 0; i < f.landmarks!.length; i++) {
    const s = f.landmarks![i].sM;
    if (!isFiniteNumber(s) || s < 0 || s >= axis.totalLengthM) {
      return fail(`landmarks[${i}].sM = ${String(s)} liegt ausserhalb 0..${axis.totalLengthM.toFixed(1)}`);
    }
    if (typeof f.landmarks![i].name !== "string" || f.landmarks![i].name.length === 0) {
      return fail(`landmarks[${i}] hat keinen Namen`);
    }
  }

  for (let i = 0; i < f.areas!.length; i++) {
    const area = f.areas![i];
    if (!Array.isArray(area.triangles) || area.triangles.length % 3 !== 0) {
      return fail(`areas[${i}].triangles ist keine Dreiecksliste`);
    }
    const vertexCount = area.outline.length / 2;
    for (const idx of area.triangles) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= vertexCount) {
        return fail(`areas[${i}].triangles zeigt mit ${idx} ausserhalb des Umrisses`);
      }
    }
  }

  return f as RouteFile;
}

function assertSortedByS(
  values: number[],
  what: string,
  field: string,
  fail: (d: string) => never,
): void {
  for (let i = 1; i < values.length; i++) {
    if (values[i] < values[i - 1]) {
      fail(`${what} ist bei ${i} nicht nach ${field} sortiert (${values[i - 1]} vor ${values[i]})`);
    }
  }
}

export function validateRouteIndex(data: unknown, source: string): RouteIndexFile {
  if (typeof data !== "object" || data === null) throw new RouteFormatError(source, "kein Objekt");
  const f = data as Partial<RouteIndexFile>;
  if (f.formatVersion !== 1) throw new RouteFormatError(source, "formatVersion ist nicht 1");
  if (!Array.isArray(f.routes)) throw new RouteFormatError(source, "routes ist kein Array");
  return f as RouteIndexFile;
}
