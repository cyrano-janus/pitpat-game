import { Scene, UniversalCamera, Vector3 } from "@babylonjs/core";

/**
 * FP-Kamera fuer M2: reine Vorwaertsbewegung, keine manuelle Steuerung.
 * "Hands-free" ist Leitregel 1 aus docs/PLAN.md - dein Tempo *ist* der
 * Controller, es gibt keine Maus-/Tastatur-Kamerakontrolle im Spiel selbst
 * (die Pfeiltasten der SimSource sind nur ein Entwickler-Werkzeug).
 *
 * Kopfbewegung/FOV-Kick je nach Bedrohungsstufe kommt erst mit M3/M4.
 */
export function createFirstPersonCamera(scene: Scene): UniversalCamera {
  const camera = new UniversalCamera("fpCamera", new Vector3(0, 1.7, 0), scene);
  camera.setTarget(new Vector3(0, 1.7, 1));
  camera.minZ = 0.05;
  camera.maxZ = 300;
  camera.fov = 1.0;
  return camera;
}
