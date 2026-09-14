import type { RouteFile, RouteIndexEntry } from "./types";
import { RouteFormatError, validateRouteFile, validateRouteIndex } from "./validate";

/**
 * Laedt Streckendateien aus public/routes/.
 *
 * Warum fetch aus public/ und nicht import.meta.glob: Vite verarbeitet
 * public/ bewusst nicht, sondern kopiert es. Laegen die Strecken unter src/,
 * um sie globben zu koennen, landete jede Geometrie im JS-Bundle - bei zehn
 * Strecken ist das Bundle hin. docs/PLAN.md §2 verlangt ausdruecklich
 * progressives Nachladen. Praezedenzfall ist ReplaySource, die
 * /recordings/sample_session.csv genauso holt.
 */

export const ROUTES_BASE = "/routes";

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new RouteFormatError(url, `HTTP ${response.status} ${response.statusText}`);
  }
  try {
    return await response.json();
  } catch (cause) {
    throw new RouteFormatError(url, `kein gueltiges JSON (${String(cause)})`);
  }
}

/**
 * Die Auswahlliste. Bewusst eine eigene, kleine Datei: sie wird beim Start
 * geladen, die Geometrie erst nach der Auswahl.
 *
 * Fehlt der Index (Pipeline noch nicht gelaufen, frischer Klon), ist das
 * KEIN Fehler - der Briefing-Bildschirm zeigt dann "keine Strecken" und
 * laesst die generische Gerade laufen. docs/assets.md haelt fest, was
 * passiert, wenn ein fehlendes Asset den Bootstrap reisst: schwarzer
 * Bildschirm ohne Meldung. Das soll sich nicht wiederholen.
 */
export async function loadRouteIndex(signal?: AbortSignal): Promise<RouteIndexEntry[]> {
  const url = `${ROUTES_BASE}/index.json`;
  try {
    const data = await fetchJson(url, signal);
    return validateRouteIndex(data, url).routes;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    console.warn(`[route] Kein Streckenverzeichnis unter ${url} - es wird ohne Strecke gelaufen.`, error);
    return [];
  }
}

/**
 * Eine Strecke. Anders als beim Index ist ein Fehler hier hart: der Nutzer
 * hat diese Strecke ausdruecklich gewaehlt, still etwas anderes zu laden
 * waere schlimmer als eine Meldung.
 */
export async function loadRoute(id: string, signal?: AbortSignal): Promise<RouteFile> {
  const url = `${ROUTES_BASE}/${encodeURIComponent(id)}.json`;
  return validateRouteFile(await fetchJson(url, signal), url);
}
