/**
 * Zurueckgelegte Distanz des Spielers entlang der Strecke - die einzige
 * Bewegungsgroesse, die das Spiel kennt. Wird pro festem Zeitschritt aus der
 * geglaetteten Telemetrie-Geschwindigkeit integriert (nicht aus dem rohen
 * `distance_m`-Feld des Geraets, das nur 1-4x/Sekunde aktualisiert).
 */
export class Player {
  distanceM = 0;

  update(dt: number, speedKmh: number): void {
    this.distanceM += (speedKmh / 3.6) * dt;
  }
}
