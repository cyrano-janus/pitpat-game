/**
 * Die Naht, an der die Strecke ins Spiel kommt.
 *
 * main.ts stand bisher auf zwei Zeilen:
 *
 *     camera.position.z = player.distanceM;
 *     track.update(player.distanceM);
 *
 * Darin steckt die Annahme, dass die Kamera entlang +Z laeuft - genau die
 * muss weg. Eine World absorbiert BEIDE Zeilen; main.ts weiss danach nur
 * noch, dass es eine Distanz gibt.
 */
export interface WorldPose {
  x: number;
  z: number;
  /** 0 = Blick nach +Z, wie bei der geraden Strecke. */
  headingRad: number;
}

export interface World {
  readonly name: string;
  /** Rundenlaenge in Metern, oder null fuer die endlose Gerade. */
  readonly lapLengthM: number | null;
  /** Einmal pro Bild: Welt nachfuehren UND Kamera setzen. */
  update(distanceM: number, dt: number): void;
  /** Kamerapose dieses Bildes. */
  readonly pose: WorldPose;
  /**
   * Pose an beliebiger Bogenlaenge. Gebraucht fuer die Horde, die hinter
   * dem Spieler sitzt - in einer Kurve ist "hinter mir" nicht "kleineres Z".
   */
  poseAt(distanceM: number, out?: WorldPose): WorldPose;
  /** Gierrate dieses Bildes [Grad/s]; 0 auf der Geraden. Grundlage der
   *  Komfort-Vignette nach docs/PLAN.md §8. */
  readonly yawRateDegPerS: number;
  dispose(): void;
}
