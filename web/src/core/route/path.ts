import { CM_PER_M, type RouteFile } from "./types";
import { resampleClosed, ringLength, roundCorners, signedArea, smoothClosed } from "./geometry";

/** Eine Stelle auf der Strecke. Meter, Weltkoordinaten x = Ost, z = Nord. */
export interface RouteSample {
  x: number;
  z: number;
  /** 0 = Blick nach +Z, wie die alte gerade Strecke. Im Bogenmass. */
  headingRad: number;
  /** Vorzeichenbehaftete Kruemmung [1/m] - Grundlage der Komfort-Vignette. */
  curvature: number;
}

export interface RoutePathOptions {
  /** Abtastschritt in Metern. Kleiner = glatter, mehr Speicher. */
  resampleStepM?: number;
  /** Mindest-Kurvenradius der Eckenverrundung. Siehe roundCorners(). */
  minCornerRadiusM?: number;
  smoothingPasses?: number;
  smoothingHalfWidthM?: number;
  /** Fensterbreite der zentralen Differenz fuer die Blickrichtung. */
  headingWindowM?: number;
}

const DEFAULTS: Required<RoutePathOptions> = {
  resampleStepM: 1.0,
  minCornerRadiusM: 10,
  smoothingPasses: 2,
  smoothingHalfWidthM: 4,
  headingWindowM: 2,
};

/** Differenz auf -pi..pi normieren. */
export function wrapPi(a: number): number {
  let v = a;
  while (v > Math.PI) v -= 2 * Math.PI;
  while (v < -Math.PI) v += 2 * Math.PI;
  return v;
}

/**
 * Die Wegachse als bogenlaengen-parametrisierter, geschlossener Ring.
 *
 * Der Trick steckt im Aufbau, nicht im Zugriff: die Achse wird beim Laden
 * auf einen KONSTANTEN Schritt neu abgetastet. Danach ist sampleAt() ein
 * Indexzugriff ohne jede Suche.
 *
 * Babylons Path3D waere die naheliegende Alternative und ist verworfen:
 * dessen _updatePointAtData() macht eine Linearsuche ab Index 0 mit einem
 * Vector3.Distance pro Schritt und zwei Vector3-Allokationen pro Treffer.
 * Bei einer 4-km-Runde sind das bis zu 4000 Wurzelberechnungen je Aufruf,
 * und aufgerufen wird mehrfach pro Bild (Kamera, Horde, Kacheln). Path3D
 * ist ein Bauzeit-Werkzeug, kein Renderloop-Werkzeug.
 *
 * Kein Babylon-Import: audio/ und ui/ brauchen diese Klasse ebenfalls.
 */
export class RoutePath {
  readonly lapLengthM: number;
  readonly stepM: number;
  readonly sampleCount: number;
  readonly signedAreaM2: number;

  private readonly xs: Float64Array;
  private readonly zs: Float64Array;
  // Richtung getrennt als sin/cos, NICHT als Winkel. Wuerde man Winkel
  // direkt interpolieren, entstuende am +-pi-Schnitt eine volle Drehung um
  // 360 Grad innerhalb eines Meters - ein harter Ruck, genau einmal pro
  // Runde, an einer scheinbar zufaelligen Stelle.
  private readonly sinH: Float64Array;
  private readonly cosH: Float64Array;
  private readonly curv: Float64Array;

  private constructor(
    xs: Float64Array,
    zs: Float64Array,
    sinH: Float64Array,
    cosH: Float64Array,
    curv: Float64Array,
    lapLengthM: number,
    signedAreaM2: number,
  ) {
    this.xs = xs;
    this.zs = zs;
    this.sinH = sinH;
    this.cosH = cosH;
    this.curv = curv;
    this.lapLengthM = lapLengthM;
    this.sampleCount = xs.length;
    this.stepM = lapLengthM / xs.length;
    this.signedAreaM2 = signedAreaM2;
  }

  /**
   * `pts` ist ein geschlossener Ring in Metern, flach [x0,z0,x1,z1,...],
   * der erste Punkt am Ende NICHT wiederholt.
   */
  static fromCenterline(pts: ArrayLike<number>, options?: RoutePathOptions): RoutePath {
    const o = { ...DEFAULTS, ...options };
    if (pts.length < 6) {
      throw new Error(`Wegachse braucht mindestens 3 Punkte, hat ${pts.length / 2}`);
    }

    // 1. Ecken verrunden, solange die Geometrie noch die Originalpunkte hat.
    const rounded = roundCorners(pts, o.minCornerRadiusM);

    // 2. Gleichmaessig abtasten, damit der Glaettungsfilter ueberall gleich
    //    stark wirkt - auf einer ungleich dichten OSM-Polylinie wuerde er
    //    dort stark glaetten, wo zufaellig viele Knoten liegen.
    const step = o.resampleStepM;
    const denseCount = Math.max(8, Math.round(ringLength(rounded) / step));
    const dense = resampleClosed(rounded, denseCount);

    // 3. Glaetten.
    const k = Math.round(o.smoothingHalfWidthM / step);
    const smoothed = smoothClosed(dense.x, dense.z, k, o.smoothingPasses);

    // 4. Glaetten verkuerzt den Ring geringfuegig. Deshalb ERNEUT abtasten,
    //    statt die Laenge von vorher weiterzuschleppen - sonst liefe die
    //    Spielerposition schleichend gegen die tatsaechliche Geometrie.
    const flat = new Float64Array(smoothed.x.length * 2);
    for (let i = 0; i < smoothed.x.length; i++) {
      flat[2 * i] = smoothed.x[i];
      flat[2 * i + 1] = smoothed.z[i];
    }
    const count = Math.max(8, Math.round(ringLength(flat) / step));
    const final = resampleClosed(flat, count);

    // 5. Blickrichtung aus zentralen Differenzen ueber ein Fenster, nicht
    //    aus dem direkten Nachbarn. Das ist selbst schon ein Tiefpass und
    //    kostet nichts.
    const n = final.x.length;
    const realStep = final.totalLengthM / n;
    const w = Math.max(1, Math.round(o.headingWindowM / realStep));
    const sinH = new Float64Array(n);
    const cosH = new Float64Array(n);
    const heading = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - w + n) % n;
      const b = (i + w) % n;
      const dx = final.x[b] - final.x[a];
      const dz = final.z[b] - final.z[a];
      const h = Math.atan2(dx, dz); // heading 0 => +Z, wie render/camera.ts
      heading[i] = h;
      sinH[i] = Math.sin(h);
      cosH[i] = Math.cos(h);
    }

    const curv = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      curv[i] = wrapPi(heading[b] - heading[a]) / (2 * realStep);
    }

    return new RoutePath(
      final.x,
      final.z,
      sinH,
      cosH,
      curv,
      final.totalLengthM,
      signedArea(flat),
    );
  }

  /** Aus einer geladenen Streckendatei. Rechnet Zentimeter in Meter um. */
  static fromFile(file: RouteFile, options?: RoutePathOptions): RoutePath {
    const cm = file.axis.points;
    const m = new Float64Array(cm.length);
    for (let i = 0; i < cm.length; i++) m[i] = cm[i] / CM_PER_M;
    return RoutePath.fromCenterline(m, options);
  }

  /** Bogenlaenge auf 0..lapLengthM normieren - auch fuer negative Werte. */
  wrap(distanceM: number): number {
    const s = distanceM % this.lapLengthM;
    return s < 0 ? s + this.lapLengthM : s;
  }

  /** Angefangene Runde, 0-basiert. Abgeleitet, nicht mitgezaehlt. */
  lapAt(distanceM: number): number {
    return Math.floor(distanceM / this.lapLengthM);
  }

  /** Kuerzeste vorzeichenbehaftete Differenz b-a auf dem Ring. */
  ringDelta(aM: number, bM: number): number {
    const half = this.lapLengthM / 2;
    let d = (this.wrap(bM) - this.wrap(aM)) % this.lapLengthM;
    if (d > half) d -= this.lapLengthM;
    if (d < -half) d += this.lapLengthM;
    return d;
  }

  /**
   * Position und Blickrichtung bei Bogenlaenge `distanceM`. `out`
   * wiederverwenden, wenn pro Bild mehrfach abgetastet wird - der
   * Renderloop soll nichts allozieren.
   */
  sampleAt(distanceM: number, out?: RouteSample): RouteSample {
    const target = out ?? { x: 0, z: 0, headingRad: 0, curvature: 0 };
    const n = this.sampleCount;
    const s = this.wrap(distanceM);
    const f = s / this.stepM;
    let i = Math.floor(f);
    // Gleitkomma-Rand: s kann beliebig nah an lapLengthM liegen.
    if (i >= n) i = n - 1;
    if (i < 0) i = 0;
    const t = f - i;
    const j = (i + 1) % n; // Ringschluss ohne Sonderfall

    target.x = this.xs[i] + (this.xs[j] - this.xs[i]) * t;
    target.z = this.zs[i] + (this.zs[j] - this.zs[i]) * t;
    target.headingRad = Math.atan2(
      this.sinH[i] + (this.sinH[j] - this.sinH[i]) * t,
      this.cosH[i] + (this.cosH[j] - this.cosH[i]) * t,
    );
    target.curvature = this.curv[i] + (this.curv[j] - this.curv[i]) * t;
    return target;
  }

  /** Umschliessendes Rechteck der Achse in Metern - fuer die Kartenansicht. */
  bounds(): { minX: number; minZ: number; maxX: number; maxZ: number } {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < this.sampleCount; i++) {
      if (this.xs[i] < minX) minX = this.xs[i];
      if (this.xs[i] > maxX) maxX = this.xs[i];
      if (this.zs[i] < minZ) minZ = this.zs[i];
      if (this.zs[i] > maxZ) maxZ = this.zs[i];
    }
    return { minX, minZ, maxX, maxZ };
  }
}
