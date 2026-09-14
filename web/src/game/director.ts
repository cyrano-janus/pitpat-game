/**
 * Bestimmt v_horde (docs/PLAN.md §1/§4). Erster, einfacher Ansatz fuer M4:
 * abwechselnde Ruhe- und Chase-Phasen mit zufaelliger Dauer - kein
 * Missions-Skript (kommt erst in M5). Die Bedrohung entsteht schon aus
 * diesem simplen Wechsel: in der Chase-Phase ist die Horde schneller als
 * der Spieler UND hat eine Mindestgeschwindigkeit, damit Stehenbleiben
 * waehrend einer Chase nicht risikofrei ist.
 */
export type DirectorPhase = "calm" | "chase";

export interface DirectorConfig {
  calmSpeedFactor: number;
  chaseSpeedFactor: number;
  chaseFloorKmh: number;
  calmDurationRangeS: [number, number];
  chaseDurationRangeS: [number, number];
}

export const DEFAULT_DIRECTOR_CONFIG: DirectorConfig = {
  calmSpeedFactor: 0.65,
  chaseSpeedFactor: 1.08,
  chaseFloorKmh: 3,
  calmDurationRangeS: [45, 90],
  chaseDurationRangeS: [20, 35],
};

export class Director {
  private readonly config: DirectorConfig;
  private phase: DirectorPhase = "calm";
  private phaseRemainingS: number;

  constructor(config: Partial<DirectorConfig> = {}, randomFn: () => number = Math.random) {
    this.config = { ...DEFAULT_DIRECTOR_CONFIG, ...config };
    this.random = randomFn;
    this.phaseRemainingS = this.randomInRange(this.config.calmDurationRangeS);
  }

  private readonly random: () => number;

  /** Einmal pro festem Zeitschritt aufrufen, liefert v_horde in km/h. */
  update(dt: number, playerSpeedKmh: number): number {
    this.phaseRemainingS -= dt;
    if (this.phaseRemainingS <= 0) {
      this.togglePhase();
    }

    if (this.phase === "chase") {
      return Math.max(playerSpeedKmh * this.config.chaseSpeedFactor, this.config.chaseFloorKmh);
    }
    return playerSpeedKmh * this.config.calmSpeedFactor;
  }

  get currentPhase(): DirectorPhase {
    return this.phase;
  }

  private togglePhase(): void {
    if (this.phase === "calm") {
      this.phase = "chase";
      this.phaseRemainingS = this.randomInRange(this.config.chaseDurationRangeS);
    } else {
      this.phase = "calm";
      this.phaseRemainingS = this.randomInRange(this.config.calmDurationRangeS);
    }
  }

  private randomInRange([min, max]: [number, number]): number {
    return min + this.random() * (max - min);
  }
}
