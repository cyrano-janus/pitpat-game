import { type AssetContainer, LoadAssetContainerAsync, type Scene } from "@babylonjs/core";
import "@babylonjs/loaders";

/**
 * Requisiten aus zwei Kenney.nl-Paketen (CC0-Lizenz, siehe jeweilige
 * License.txt) - erste echte Assets statt der Box-Platzhalter aus M2/M3.
 * Jedes Modell wird einmal als AssetContainer geladen und danach beliebig
 * oft per `instantiateModelsToScene()` in die Strecke gesetzt (track.ts).
 *
 * `road-straight.glb` liegt im Ordner, wird aber NICHT geladen: Es ist Teil
 * eines modularen Straßensystems (mit eigenen Rand-/Bordstein-Teilen wie
 * `road-side`) und keine einfache Asphalt-Kachel zum Nebeneinanderreihen.
 * 6x20 Stück davon aneinandergereiht sahen aus wie Bretter, nicht wie eine
 * Straße - siehe docs/assets.md. Der Boden ist stattdessen eine echte
 * Kopfsteinpflaster-Textur (Poly Haven) auf einer durchgehenden Ebene.
 */
const ROADS_BASE_URL = "/assets/models/city-kit-roads/";
const COMMERCIAL_BASE_URL = "/assets/models/city-kit-commercial/";

export interface TrackAssets {
  lightCurved: AssetContainer;
  lightSquare: AssetContainer;
  dumpster: AssetContainer;
  constructionBarrier: AssetContainer;
  constructionCone: AssetContainer;
  electricityPole: AssetContainer;
  /** Fassaden-Row hinter den Strassenrequisiten, siehe track.ts. */
  buildings: AssetContainer[];
}

function load(baseUrl: string, scene: Scene, filename: string): Promise<AssetContainer> {
  return LoadAssetContainerAsync(baseUrl + filename, scene);
}

export async function loadTrackAssets(scene: Scene): Promise<TrackAssets> {
  const buildingFiles = [
    "low-detail-building-a.glb",
    "low-detail-building-b.glb",
    "low-detail-building-c.glb",
    "low-detail-building-d.glb",
    "low-detail-building-e.glb",
    "low-detail-building-h.glb",
  ];

  const [lightCurved, lightSquare, dumpster, constructionBarrier, constructionCone, electricityPole, ...buildings] =
    await Promise.all([
      load(ROADS_BASE_URL, scene, "light-curved.glb"),
      load(ROADS_BASE_URL, scene, "light-square.glb"),
      load(ROADS_BASE_URL, scene, "dumpster.glb"),
      load(ROADS_BASE_URL, scene, "construction-barrier.glb"),
      load(ROADS_BASE_URL, scene, "construction-cone.glb"),
      load(ROADS_BASE_URL, scene, "electricity-pole.glb"),
      ...buildingFiles.map((f) => load(COMMERCIAL_BASE_URL, scene, f)),
    ]);
  return {
    lightCurved,
    lightSquare,
    dumpster,
    constructionBarrier,
    constructionCone,
    electricityPole,
    buildings,
  };
}
