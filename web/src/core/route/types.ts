/**
 * Das Streckenformat - der Vertrag zwischen dem Bauzeit-Werkzeug
 * (web/tools/route/, schreibt) und dem Spiel (liest).
 *
 * Warum hier und nicht doppelt: docs/PLAN.md §6 haelt fuer den BLE-Decoder
 * fest, dass zwei Implementierungen desselben Formats still auseinander
 * driften, und loest das ueber gemeinsame Testdaten. Hier laesst sich das
 * Problem ganz vermeiden - Werkzeug und Spiel importieren dieselbe Datei.
 * Aendert sich das Schema, brechen beide Seiten gleichzeitig, und genau das
 * ist gewollt.
 *
 * Warum in core/ und nicht in render/: core/, game/ und ui/ importieren
 * heute kein Babylon (nachgeprueft). Laege der Streckencode in render/,
 * muessten audio/ und ui/ ihn ueber die Render-Schicht beziehen und waeren
 * damit von Babylon abhaengig. Dieselbe Begruendung wie bei core/threat.ts.
 */

/**
 * Herkunftsnachweis. Wandert mit der Datei mit - auch wenn jemand nur die
 * JSON kopiert, reist die Namensnennung mit. OSM-Daten stehen unter ODbL,
 * siehe docs/geodata.md.
 */
export interface RouteAttribution {
  source: "OpenStreetMap";
  licence: "ODbL-1.0";
  text: string; // "© OpenStreetMap-Mitwirkende"
  url: string;
  extractedAt: string; // ISO 8601 UTC
  overpassEndpoint: string;
  toolVersion: string;
  /**
   * true, sobald die Spec von Hand eingetragene Wegstuecke enthaelt. Dann
   * stammt nicht alles aus OSM, und das muss sichtbar bleiben, statt die
   * Fremdgeometrie unter der OSM-Namensnennung zu verstecken.
   */
  containsManualGeometry: boolean;
}

/**
 * Die Wegachse als geschlossener Ring.
 *
 * ALLE Koordinaten in dieser Datei sind ganzzahlige ZENTIMETER in einer
 * lokalen ENU-Ebene um `anchor`: x = Ost, z = Nord. Zwei Gruende:
 *
 * 1. Groesse. JSON schreibt Zahlen als Text - "1234" sind vier Zeichen,
 *    "12.34567890123" sind vierzehn. Bei 100k Koordinaten entscheidet das
 *    ueber 120 kB gegen 400 kB.
 * 2. Diffbarkeit. Ganzzahlen sind stabil; Gleitkomma-Ausgabe schwankt je
 *    nach Rechenweg im letzten Bit und macht jeden git diff wertlos.
 *
 * 1 cm liegt zwei Groessenordnungen unter der Lagegenauigkeit der
 * OSM-Geometrie selbst - die Quantisierung ist nicht die Fehlerquelle.
 */
export interface RouteAxis {
  closed: true;
  /**
   * Gesamtlaenge der Schleife in Metern. Die Laufzeit rechnet
   * s = distanceM % totalLengthM; bei s = totalLengthM beginnt Runde 2.
   */
  totalLengthM: number;
  /**
   * Flach: [x0,z0, x1,z1, ...] in Zentimetern. Der erste Punkt ist am Ende
   * NICHT wiederholt - das Schlusssegment v[n-1] -> v[0] ist implizit.
   * Damit kann die Schliessbedingung gar nicht verletzt werden, statt sie
   * pruefen zu muessen.
   */
  points: number[];
  /**
   * Kumulierte Bogenlaenge je Stuetzpunkt in Zentimetern, cum[0] = 0.
   * Redundant zu `points`, aber die Laufzeit soll pro Frame keine Wurzeln
   * ziehen muessen.
   */
  cumulativeCm: number[];
  /**
   * Vorzeichenbehaftete Flaeche des Rings in m² (Gausssche Trapezformel).
   * Das Vorzeichen kodiert die Umlaufrichtung und ist die Gegenprobe gegen
   * eine gespiegelte Welt: ENU ist rechtshaendig, Babylon linkshaendig, und
   * eine naive Achsenzuordnung dreht die Schleife um. Karte und 3D-Welt
   * muessen dasselbe Vorzeichen ergeben.
   */
  signedAreaM2: number;
  /** Fahrbahnbreite je Stuetzpunkt in Zentimetern. Ersetzt LANE_WIDTH. */
  widthCm: number[];
  /** OSM-Way-ID je Abschnitt - fuer Nachvollziehbarkeit und Debug-Faerbung. */
  sourceWayIds: number[];
}

/**
 * Woher die Hoehe eines Gebaeudes stammt. "Eine Behauptung ohne Gegenprobe
 * ist eine Vermutung" - geschaetzte Hoehen bleiben als geschaetzt markiert,
 * statt sich als Datum auszugeben.
 */
export type BuildingHeightSource = "height" | "levels" | "default";

export interface RouteBuilding {
  osmId: number;
  name?: string;
  /** Aussenring, flach, Zentimeter, implizit geschlossen. */
  outline: number[];
  heightM: number;
  heightSource: BuildingHeightSource;
  /**
   * Bogenlaenge der naechstgelegenen Stelle auf der Route, in Metern. Der
   * Streaming-Schluessel: alle Gegenstaende sind danach sortiert, damit die
   * Laufzeit mit einem wandernden Indexfenster arbeiten kann, statt jedes
   * Bild die ganze Liste zu durchsuchen.
   */
  nearestSM: number;
  distanceToRouteM: number;
}

export type RouteAreaKind =
  | "water"
  | "grass"
  | "wood"
  | "scrub"
  | "garden"
  | "playground"
  | "pitch"
  | "pedestrian"
  | "parking"
  | "cemetery";

export interface RouteArea {
  osmId: number;
  name?: string;
  kind: RouteAreaKind;
  /** Aussenring, flach, Zentimeter, implizit geschlossen. */
  outline: number[];
  /**
   * Dreiecksindizes in `outline` (je drei Indizes ein Dreieck), zur BAUZEIT
   * berechnet. Grund: Babylons PolygonMeshBuilder braucht `earcut`, das
   * @babylonjs/core NICHT mitbringt - polygonMesh.js benutzt den Bezeichner
   * als freie globale Referenz ohne Import, ein Aufruf ohne Injektion wirft
   * einen ReferenceError. docs/PLAN.md §5 haelt die Laufzeitabhaengigkeiten
   * bewusst knapp, also trianguliert das Werkzeug und das Spiel bekommt
   * fertige Indizes. Gebaeude brauchen das nicht: aus 1,7 m Augenhoehe im
   * Nachtnebel sieht man nie ein Dach, nur Waende - und eine Wand ist zwei
   * Dreiecke pro Umrisskante.
   */
  triangles: number[];
  nearestSM: number;
  distanceToRouteM: number;
}

export type LandmarkKind =
  | "building"
  | "fountain"
  | "playground"
  | "monument"
  | "artwork"
  | "water"
  | "street"
  | "other";

export interface RouteLandmark {
  osmId: number;
  osmType: "node" | "way";
  /** Ohne Namen keine Landmarke - ein unbenannter Punkt sagt nichts an. */
  name: string;
  kind: LandmarkKind;
  x: number; // Zentimeter
  z: number; // Zentimeter
  /** Bogenlaenge der naechsten Stelle auf der Route [m]. Grundlage fuer
   *  "Noch 400 m bis zum Kurhaus". */
  sM: number;
  /** Seitlicher Abstand [m]; negativ = links der Laufrichtung, positiv =
   *  rechts. Nur belastbar, wenn signedAreaM2 stimmt. */
  lateralM: number;
  /** Text fuers Strassenschild, falls beschildert wird. */
  signText?: string;
  /**
   * Darf die Funkstimme das ansagen? Das Werkzeug setzt es nach einer
   * konservativen Regel (benannt, kurz genug, passende Art) und die Spec
   * kann es ueberschreiben - damit erfindet das Werkzeug keine Ansagen.
   */
  announceable: boolean;
}

/**
 * Was beim Bau herauskam. Steht in der Datei, damit die Luecken belegt sind
 * statt still zu fehlen - insbesondere die uebersprungenen Multipolygone und
 * der Anteil geschaetzter Gebaeudehoehen.
 */
export interface RouteBuildStats {
  osmElementsRead: number;
  buildingsWithoutHeightTag: number;
  skippedRelations: number;
  routeVertexCountRaw: number;
  routeVertexCountSimplified: number;
  simplifyEpsilonM: { route: number; building: number; area: number };
  /** Richtungswechsel am Rundenschluss in Grad. Ueber ~20° knickt die
   *  Kamera bei jedem Rundenwechsel sichtbar um. */
  seamTurnAngleDeg: number;
}

export interface RouteFile {
  formatVersion: 1;
  id: string;
  name: string;
  attribution: RouteAttribution;
  /**
   * Ankerpunkt der lokalen ENU-Ebene. Steht fest in der Spec und wird NICHT
   * aus der Bounding-Box berechnet - sonst verschieben sich bei jedem
   * Neubau saemtliche Koordinaten und der Diff ist wertlos.
   */
  anchor: { lat: number; lon: number };
  bbox: [south: number, west: number, north: number, east: number];
  axis: RouteAxis;
  /** Nach `nearestSM` aufsteigend sortiert. */
  buildings: RouteBuilding[];
  /** Nach `nearestSM` aufsteigend sortiert. */
  areas: RouteArea[];
  /** Nach `sM` aufsteigend sortiert. */
  landmarks: RouteLandmark[];
  build: RouteBuildStats;
}

/** Ein Eintrag der Auswahlliste. Bewusst ohne Geometrie - der Index wird
 *  beim Start geladen, die Streckendateien erst bei der Auswahl. */
export interface RouteIndexEntry {
  id: string;
  name: string;
  lengthM: number;
  closed: boolean;
  landmarkCount: number;
  bytes: number;
  extractedAt: string;
}

export interface RouteIndexFile {
  formatVersion: 1;
  routes: RouteIndexEntry[];
}

/** Zentimeter -> Meter. Steht hier, damit Werkzeug und Spiel denselben
 *  Faktor benutzen und niemand ihn irgendwo hart hinschreibt. */
export const CM_PER_M = 100;
