import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Overpass-Anbindung mit Plattencache.
 *
 * Zwei Dinge, die in der Praxis zaehlen und nicht offensichtlich sind:
 *
 * 1. Die oeffentliche Instanz antwortet bei Ueberlast mit HTTP **200** und
 *    einer HTML-Fehlerseite, nicht mit einem Fehlerstatus. Geprueft wird
 *    deshalb der INHALT, nicht der Code.
 * 2. Antworten werden gecacht. Das macht Wiederholbaeufe reproduzierbar und
 *    haelt die Last von einem fremden Dienst fern. Der Cache ist eine
 *    unveraenderte Teilkopie der OSM-Datenbank und gehoert nicht ins Repo -
 *    er steht in der .gitignore.
 */

export const DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter";
const USER_AGENT = "deadrun-route-builder/0.1 (Hobbyprojekt, Laufband-Spiel)";

export interface OverpassOptions {
  endpoint?: string;
  cacheDir?: string;
  /** Nur aus dem Cache lesen, nie ins Netz. Fuer reproduzierbare Neubauten. */
  offline?: boolean;
  attempts?: number;
  /** Wartezeit zwischen Versuchen [ms]. Die Instanz ist oft nur kurz belegt. */
  backoffMs?: number;
}

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Record<string, string>;
  nodes?: number[];
  geometry?: { lat: number; lon: number }[];
  lat?: number;
  lon?: number;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
}

export interface OverpassResult {
  elements: OverpassElement[];
  timestamp: string;
  fromCache: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function overpassQuery(query: string, options: OverpassOptions = {}): Promise<OverpassResult> {
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const cacheDir = options.cacheDir ?? join(process.cwd(), "tools/route/.cache");
  const attempts = options.attempts ?? 8;
  const backoffMs = options.backoffMs ?? 15000;

  // Der Cache-Schluessel haengt an Abfrage UND Endpunkt: dieselbe Abfrage
  // gegen einen anderen Spiegel ist eine andere Antwort.
  const key = createHash("sha256").update(`${endpoint}\n${query}`).digest("hex").slice(0, 32);
  const cacheFile = join(cacheDir, `${key}.json`);

  if (existsSync(cacheFile)) {
    const parsed = JSON.parse(readFileSync(cacheFile, "utf-8"));
    return { elements: parsed.elements, timestamp: parsed.osm3s?.timestamp_osm_base ?? "", fromCache: true };
  }
  if (options.offline) {
    throw new Error(`--offline, aber kein Cache fuer diese Abfrage unter ${cacheFile}`);
  }

  let lastProblem = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response: Response;
    let text: string;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
        body: new URLSearchParams({ data: query }),
      });
      text = await response.text();
    } catch (cause) {
      // Verbindungsabbruch, DNS, Timeout: genauso ein Wiederholungsfall wie
      // eine HTML-Fehlerseite. Ein einzelner Abbruch darf den Bau nicht
      // reissen, nachdem die Achse schon steht.
      lastProblem = `Netzfehler: ${cause instanceof Error ? cause.message : String(cause)}`;
      process.stderr.write(`  Overpass-Versuch ${attempt}/${attempts} fehlgeschlagen: ${lastProblem}\n`);
      if (attempt < attempts) await sleep(backoffMs);
      continue;
    }

    // Siehe Punkt 1 im Docstring: der Statuscode luegt.
    if (!text.trimStart().startsWith("{")) {
      const match = /Error<\/strong>:\s*([^<]{0,160})/.exec(text);
      lastProblem = match ? match[1].trim() : `HTTP ${response.status}, kein JSON`;
      process.stderr.write(`  Overpass-Versuch ${attempt}/${attempts} abgewiesen: ${lastProblem}\n`);
      if (attempt < attempts) await sleep(backoffMs);
      continue;
    }

    const parsed = JSON.parse(text);
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, text, "utf-8");
    return { elements: parsed.elements, timestamp: parsed.osm3s?.timestamp_osm_base ?? "", fromCache: false };
  }
  throw new Error(`Overpass nach ${attempts} Versuchen nicht erreichbar. Zuletzt: ${lastProblem}`);
}

/** Wege der Strecke selbst, mit Geometrie UND Knoten-IDs.
 *  Geprueft: `out geom` liefert beides, ein Rueckfall auf `>;` ist unnoetig. */
export function wayQuery(wayIds: readonly number[]): string {
  return `[out:json][timeout:120];\nway(id:${wayIds.join(",")});\nout geom;`;
}

/** Wegenetz eines Ausschnitts - Grundlage fuer die Schleifensuche. */
export function networkQuery(bbox: readonly [number, number, number, number]): string {
  const b = bbox.join(",");
  return (
    `[out:json][timeout:180];\n` +
    `way["highway"~"^(footway|path|pedestrian|cycleway|track|service|living_street)$"](${b});\n` +
    `out geom;`
  );
}

/**
 * Kulisse. Die Auswahl ist an echten Daten geeicht, nicht geraten: im
 * Kurpark ist das Kurhaus ein WAY mit building=public und traegt weder
 * amenity noch tourism. Eine Abfrage nur auf benannte Knoten haette es
 * verfehlt. Siehe docs/geodata.md.
 */
export function sceneryQuery(bbox: readonly [number, number, number, number]): string {
  const b = bbox.join(",");
  return (
    `[out:json][timeout:180];\n(\n` +
    `  way["building"](${b});\n` +
    `  way["natural"~"^(water|wood|scrub|grassland)$"](${b});\n` +
    `  way["landuse"~"^(grass|forest|meadow|village_green|cemetery|recreation_ground)$"](${b});\n` +
    `  way["leisure"~"^(park|garden|playground|pitch|dog_park)$"](${b});\n` +
    `  way["amenity"~"^(fountain|parking)$"](${b});\n` +
    `  node["name"]["amenity"](${b});\n` +
    `  node["name"]["tourism"](${b});\n` +
    `  node["name"]["leisure"](${b});\n` +
    `  node["historic"](${b});\n` +
    `  node["man_made"~"^(tower|obelisk|water_tower)$"](${b});\n` +
    `);\nout geom;`
  );
}
