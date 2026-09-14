/**
 * Geometrie-Hilfen fuer die Wegachse. Bewusst getrennt von path.ts, weil
 * jede dieser Funktionen fuer sich pruefbar ist - und weil das Bauzeit-
 * Werkzeug dieselbe Bogenlaengen-Rechnung braucht wie das Spiel.
 *
 * Alle Funktionen arbeiten auf GESCHLOSSENEN Ringen in Metern: die Punkte
 * sind [x0,z0, x1,z1, ...], der erste Punkt ist am Ende NICHT wiederholt,
 * das Schlusssegment v[n-1] -> v[0] ist implizit.
 */

/** Laenge eines geschlossenen Rings in Metern. */
export function ringLength(pts: ArrayLike<number>): number {
  const n = pts.length / 2;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += Math.hypot(pts[2 * j] - pts[2 * i], pts[2 * j + 1] - pts[2 * i + 1]);
  }
  return sum;
}

/**
 * Vorzeichenbehaftete Flaeche (Gausssche Trapezformel) in m². Das Vorzeichen
 * kodiert die Umlaufrichtung und ist die Gegenprobe gegen eine gespiegelte
 * Welt - siehe RouteAxis.signedAreaM2.
 */
export function signedArea(pts: ArrayLike<number>): number {
  const n = pts.length / 2;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
  }
  return sum / 2;
}

/**
 * Ersetzt jede Ecke durch einen Kreisbogen mit Radius `radiusM`.
 *
 * Warum nicht Catmull-Rom ueber alle Stuetzpunkte: eine Catmull-Rom-Spline
 * ist C¹, nicht C² - die KRUEMMUNG springt an jedem Stuetzpunkt, und genau
 * Kruemmungsspruenge nimmt das Gleichgewichtsorgan als Stoss wahr. Sie
 * ueberschwingt ausserdem an spitzen Ecken nach aussen (die Kamera faehrt
 * durch die Hauswand) und beult GERADEN aus, wenn OSM-Knoten leicht
 * versetzt liegen - und der Grossteil einer Stadtstrecke ist gerade.
 * Eckenverrundung fasst nur die Ecke an und laesst Geraden exakt gerade.
 *
 * Der Radius ist zugleich eine geometrische Notwendigkeit: wird er kleiner
 * als die halbe Fahrbahnbreite, schlaegt beim Bandaufbau der Innenrand um
 * und die Fahrbahn verknotet sich (siehe render/routeRoad.ts). Beide
 * Stellen haengen am selben Parameter.
 */
export function roundCorners(
  pts: ArrayLike<number>,
  radiusM: number,
  maxArcStepRad = (5 * Math.PI) / 180,
): number[] {
  const n = pts.length / 2;
  if (n < 3 || radiusM <= 0) return Array.from(pts);

  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const pi = (i - 1 + n) % n;
    const ni = (i + 1) % n;
    const cx = pts[2 * i];
    const cz = pts[2 * i + 1];

    // Richtungen VOM Eckpunkt WEG zu beiden Nachbarn.
    let ax = pts[2 * pi] - cx;
    let az = pts[2 * pi + 1] - cz;
    let bx = pts[2 * ni] - cx;
    let bz = pts[2 * ni + 1] - cz;
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    if (la < 1e-9 || lb < 1e-9) {
      out.push(cx, cz); // entartete Kante - Ecke unveraendert uebernehmen
      continue;
    }
    ax /= la; az /= la; bx /= lb; bz /= lb;

    // Innenwinkel der Ecke. dot = cos(theta).
    const dot = Math.max(-1, Math.min(1, ax * bx + az * bz));
    const theta = Math.acos(dot);

    // Fast gerade (theta ~ pi): nichts zu verrunden. Fast zurueckgefaltet
    // (theta ~ 0): kein sinnvoller Bogen, Ecke stehen lassen - so etwas ist
    // ein Datenfehler und soll als solcher sichtbar bleiben.
    if (theta > Math.PI - 1e-3 || theta < 1e-3) {
      out.push(cx, cz);
      continue;
    }

    const half = theta / 2;
    // Tangentenabstand vom Eckpunkt fuer den gewuenschten Radius, begrenzt
    // auf die halbe kuerzere Nachbarkante - sonst frisst der Bogen die
    // Nachbarecke auf und der Ring ueberschlaegt sich.
    let t = radiusM / Math.tan(half);
    t = Math.min(t, la / 2, lb / 2);
    const r = t * Math.tan(half); // tatsaechlicher Radius nach Begrenzung

    const startX = cx + ax * t;
    const startZ = cz + az * t;
    const endX = cx + bx * t;
    const endZ = cz + bz * t;

    // Mittelpunkt liegt auf der Winkelhalbierenden, Abstand r / sin(theta/2).
    let mx = ax + bx;
    let mz = az + bz;
    const lm = Math.hypot(mx, mz);
    if (lm < 1e-9) {
      out.push(cx, cz);
      continue;
    }
    mx /= lm; mz /= lm;
    const centerX = cx + mx * (r / Math.sin(half));
    const centerZ = cz + mz * (r / Math.sin(half));

    const a0 = Math.atan2(startZ - centerZ, startX - centerX);
    const a1 = Math.atan2(endZ - centerZ, endX - centerX);
    // Kuerzesten Weg waehlen - der Bogen ueberstreicht immer den
    // Aussenwinkel pi - theta, nie den Gegenbogen.
    let sweep = a1 - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;

    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / maxArcStepRad));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (sweep * k) / steps;
      out.push(centerX + r * Math.cos(a), centerZ + r * Math.sin(a));
    }
  }
  return out;
}

/**
 * Tastet einen geschlossenen Ring an `count` gleich weit entfernten Stellen
 * ab. Ergebnis ist exakt bogenlaengen-parametrisiert - danach braucht
 * sampleAt() keine Suche mehr, nur noch einen Indexzugriff.
 */
export function resampleClosed(
  pts: ArrayLike<number>,
  count: number,
): { x: Float64Array; z: Float64Array; totalLengthM: number } {
  const n = pts.length / 2;
  const total = ringLength(pts);
  const x = new Float64Array(count);
  const z = new Float64Array(count);
  if (n === 0 || total <= 0) return { x, z, totalLengthM: 0 };

  const step = total / count;
  let seg = 0; // aktuelles Quellsegment
  let segStart = 0; // Bogenlaenge an dessen Anfang
  let segLen = Math.hypot(
    pts[2 * ((seg + 1) % n)] - pts[2 * seg],
    pts[2 * ((seg + 1) % n) + 1] - pts[2 * seg + 1],
  );

  // Ein Durchlauf, kein Zuruecksetzen: die Zielstellen sind aufsteigend,
  // also wandert der Segmentzeiger monoton mit. O(n + count) statt O(n·count).
  for (let i = 0; i < count; i++) {
    const target = i * step;
    while (segStart + segLen < target && seg < n - 1) {
      segStart += segLen;
      seg++;
      const nx = (seg + 1) % n;
      segLen = Math.hypot(pts[2 * nx] - pts[2 * seg], pts[2 * nx + 1] - pts[2 * seg + 1]);
    }
    const t = segLen > 1e-12 ? (target - segStart) / segLen : 0;
    const j = (seg + 1) % n;
    x[i] = pts[2 * seg] + (pts[2 * j] - pts[2 * seg]) * t;
    z[i] = pts[2 * seg + 1] + (pts[2 * j + 1] - pts[2 * seg + 1]) * t;
  }
  return { x, z, totalLengthM: total };
}

/**
 * Nullphasiger, zyklischer Glaettungsfilter ueber die Positionen.
 *
 * Zwei Eigenschaften, die beide noetig sind:
 *
 * - SYMMETRISCH, also nullphasig. Ein kausaler Filter wie der EMA in
 *   telemetry/smoothing.ts laeuft nach und versetzt die Kamera in Kurven
 *   nach aussen. Die Route ist offline bekannt - wir duerfen in die Zukunft
 *   schauen, also tun wir es.
 * - ZYKLISCH ueber den Ringschluss. Sonst bleibt genau eine Stelle pro
 *   Runde ungeglaettet, und dort ruckt es bei jedem Rundenwechsel.
 */
export function smoothClosed(
  x: Float64Array,
  z: Float64Array,
  halfWidthSamples: number,
  passes: number,
): { x: Float64Array; z: Float64Array } {
  const n = x.length;
  const k = Math.max(0, Math.floor(halfWidthSamples));
  if (k === 0 || passes <= 0 || n < 3) return { x, z };

  let cx = x;
  let cz = z;
  const width = 2 * k + 1;
  for (let p = 0; p < passes; p++) {
    const ox = new Float64Array(n);
    const oz = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sx = 0;
      let sz = 0;
      for (let d = -k; d <= k; d++) {
        const j = (i + d + n) % n; // der Ringschluss, ohne Sonderfall
        sx += cx[j];
        sz += cz[j];
      }
      ox[i] = sx / width;
      oz[i] = sz / width;
    }
    cx = ox;
    cz = oz;
  }
  return { x: cx, z: cz };
}
