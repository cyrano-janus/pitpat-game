/**
 * Mini-Rundkurs fuer Tests: Quadrat mit 100 m Kante, Umfang exakt 400 m,
 * Flaeche exakt 10.000 m². Alle Erwartungswerte in den Tests sind damit von
 * Hand nachrechenbar, und die Tests haengen nicht davon ab, dass die
 * Bauzeit-Pipeline schon gelaufen ist.
 *
 * Bewusst als TS-Modul und nicht als .json:
 *
 * - `@types/node` gehoert nicht zu den Abhaengigkeiten der Web-App, ein
 *   Lesen ueber node:fs wuerde `tsc -b` brechen.
 * - Die Vite-Cache-Falle, vor der die Arbeitsanweisung warnt, gilt fuer
 *   Dateien AUSSERHALB des Quellbaums. Diese hier liegt unter src/ und
 *   haengt damit im Modulgraph - eine Aenderung schlaegt sofort durch.
 *   Fuer den spaeteren Vertragstest gegen die tatsaechlich GEBAUTE Datei in
 *   public/routes/ gilt die Warnung weiterhin: der liest ueber node:fs.
 *
 * Der Typ ist absichtlich `unknown` - der Validator soll hier echte Arbeit
 * leisten und nicht von TypeScript vorab entlastet werden.
 */
export const ROUTE_FIXTURE: unknown = {
  "formatVersion": 1,
  "id": "fixture-quadrat",
  "name": "Testquadrat",
  "attribution": {
    "source": "OpenStreetMap",
    "licence": "ODbL-1.0",
    "text": "© OpenStreetMap-Mitwirkende",
    "url": "https://www.openstreetmap.org/copyright",
    "extractedAt": "2026-09-14T00:00:00Z",
    "overpassEndpoint": "(synthetisch, keine Abfrage)",
    "toolVersion": "fixture",
    "containsManualGeometry": true
  },
  "anchor": {
    "lat": 50.0,
    "lon": 8.0
  },
  "bbox": [
    50.0,
    8.0,
    50.001,
    8.001
  ],
  "axis": {
    "closed": true,
    "totalLengthM": 400.0,
    "points": [
      0,
      0,
      10000,
      0,
      10000,
      10000,
      0,
      10000
    ],
    "cumulativeCm": [
      0,
      10000,
      20000,
      30000
    ],
    "signedAreaM2": 10000.0,
    "widthCm": [
      600,
      600,
      600,
      600
    ],
    "sourceWayIds": [
      -1,
      -1,
      -1,
      -1
    ]
  },
  "buildings": [
    {
      "osmId": 2001,
      "name": "Konzertmuschel",
      "outline": [
        4000,
        10500,
        5500,
        10500,
        5500,
        11800,
        4000,
        11800
      ],
      "heightM": 7.5,
      "heightSource": "default",
      "nearestSM": 252.5,
      "distanceToRouteM": 11.5
    }
  ],
  "areas": [
    {
      "osmId": 3001,
      "name": "Weiher",
      "kind": "water",
      "outline": [
        -2500,
        3000,
        -800,
        3000,
        -800,
        5500,
        -2500,
        5500
      ],
      "triangles": [
        0,
        1,
        2,
        0,
        2,
        3
      ],
      "nearestSM": 357.5,
      "distanceToRouteM": 16.5
    }
  ],
  "landmarks": [
    {
      "osmId": 1000,
      "osmType": "node",
      "name": "Konzertmuschel",
      "kind": "building",
      "x": 4750,
      "z": 11150,
      "sM": 252.5,
      "lateralM": 11.5,
      "announceable": true
    },
    {
      "osmId": 1001,
      "osmType": "node",
      "name": "Weiher",
      "kind": "water",
      "x": -1650,
      "z": 4250,
      "sM": 357.5,
      "lateralM": 16.5,
      "announceable": true
    }
  ],
  "build": {
    "osmElementsRead": 0,
    "buildingsWithoutHeightTag": 1,
    "skippedRelations": 0,
    "routeVertexCountRaw": 4,
    "routeVertexCountSimplified": 4,
    "simplifyEpsilonM": {
      "route": 0.35,
      "building": 0.5,
      "area": 1.0
    },
    "seamTurnAngleDeg": 90.0
  }
};
