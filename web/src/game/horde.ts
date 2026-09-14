import type { ThreatLevel } from "../core/threat";

/**
 * Horde als Abstandsmodell (docs/PLAN.md §1/§4): "Die Horde ist ein Klang,
 * kein Mesh." Der Kern in einer Zeile aus dem Plan:
 *
 *   abstand(t) = abstand(t-1) + (v_spieler - v_horde) * dt
 *
 * `v_spieler` kommt aus der (geglaetteten) Telemetrie, `v_horde` setzt der
 * Director. Diese Klasse kennt nur den Abstand und leitet daraus die
 * Bedrohungsstufe ab - keine Ahnung von Rendering/Audio.
 */
export interface HordeConfig {
  /** Abstand, ab dem "Ruhe" gilt. */
  calmGapM: number;
  /** Abstand, ab dem "Verfolgung" statt "Gewittert" gilt. */
  chaseGapM: number;
  /** Abstand, ab dem "Griffweite" gilt. */
  graspGapM: number;
  /** Obergrenze, damit die Horde nicht beliebig weit zurueckfaellt. */
  maxGapM: number;
}

export const DEFAULT_HORDE_CONFIG: HordeConfig = {
  maxGapM: 80,
  calmGapM: 50,
  chaseGapM: 25,
  graspGapM: 8,
};

export interface HordeUpdateResult {
  caught: boolean;
}

export class Horde {
  private readonly config: HordeConfig;
  gapM: number;

  constructor(config: Partial<HordeConfig> = {}) {
    this.config = { ...DEFAULT_HORDE_CONFIG, ...config };
    this.gapM = this.config.calmGapM;
  }

  /** Einmal pro festem Zeitschritt aufrufen. */
  update(dt: number, playerSpeedKmh: number, hordeSpeedKmh: number): HordeUpdateResult {
    const deltaMPerS = (playerSpeedKmh - hordeSpeedKmh) / 3.6;
    this.gapM = clamp(this.gapM + deltaMPerS * dt, 0, this.config.maxGapM);

    const caught = this.gapM <= 0;
    if (caught) {
      // Fail-State ist Verlust, nicht Tod (docs/PLAN.md §4): kein Reset auf
      // den Ruhe-Abstand, sondern ein knapper, aber ueberlebbarer Puffer.
      this.gapM = this.config.chaseGapM;
    }
    return { caught };
  }

  get maxGapM(): number {
    return this.config.maxGapM;
  }

  get threatLevel(): ThreatLevel {
    const { calmGapM, chaseGapM, graspGapM } = this.config;
    if (this.gapM >= calmGapM) return "ruhe";
    if (this.gapM >= chaseGapM) return "gewittert";
    if (this.gapM >= graspGapM) return "verfolgung";
    return "griffweite";
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
