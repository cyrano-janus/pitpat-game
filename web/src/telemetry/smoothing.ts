import type { TelemetrySample } from "./types";

/**
 * Glaettet die niedrig getaktete Telemetrie (1-4 Hz) fuer ein mit fester
 * Rate laufendes Spiel (60 Hz). Siehe docs/PLAN.md §3, "Das unterschaetzte
 * Problem: 4 Hz gegen 60 fps".
 *
 * Zwei Anteile:
 *  - Exponentielles Filter fuer sanfte Uebergaenge (kein Ruckeln zwischen
 *    zwei Rohwerten)
 *  - Totzone gegen Zittern, wenn der Rohwert bei konstantem Tempo minimal
 *    schwankt
 *
 * `smoothingPerSecond` ist bewusst hoch genug gewaehlt, dass ein echter
 * Los-Sprint innerhalb von unter einer Sekunde im Bild ankommt (siehe Plan).
 */
export class SpeedSmoother {
  private smoothedKmh = 0;
  private lastRawKmh = 0;

  constructor(
    private readonly smoothingPerSecond = 8,
    private readonly deadzoneKmh = 0.05,
  ) {}

  onSample(sample: TelemetrySample): void {
    this.lastRawKmh = sample.speedKmh;
  }

  /** Einmal pro festem Zeitschritt aufrufen (siehe core/clock.ts). */
  update(dt: number): number {
    const diff = this.lastRawKmh - this.smoothedKmh;
    if (Math.abs(diff) >= this.deadzoneKmh) {
      const alpha = 1 - Math.exp(-this.smoothingPerSecond * dt);
      this.smoothedKmh += diff * alpha;
    }
    return this.smoothedKmh;
  }

  get rawKmh(): number {
    return this.lastRawKmh;
  }

  get smoothedValueKmh(): number {
    return this.smoothedKmh;
  }
}
