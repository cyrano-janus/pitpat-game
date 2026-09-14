import type { ThreatLevel } from "../core/threat";

/**
 * Supplies-Sammlung waehrend eines Laufs - der "Retention-Motor" liegt laut
 * docs/PLAN.md §4 zwischen den Laeufen (Basis, Fortschritt), aber gesammelt
 * wird beim Laufen. Erste einfache Regel: alle `metersPerSupply` Meter ein
 * Supply, sofern man nicht gerade in Griffweite der Horde ist. Beim
 * Einholen geht ein Teil verloren - Verlust, nicht Game Over (§4).
 */
export class LootTracker {
  private collected = 0;
  private lastMilestoneM = 0;

  constructor(private readonly metersPerSupply = 50) {}

  update(distanceM: number, threatLevel: ThreatLevel): void {
    if (threatLevel === "griffweite") return;
    while (distanceM - this.lastMilestoneM >= this.metersPerSupply) {
      this.lastMilestoneM += this.metersPerSupply;
      this.collected += 1;
    }
  }

  /** Beim Fail-State (Horde holt auf) aufrufen. Gibt die verlorene Menge zurueck. */
  onCaught(lossFraction = 0.4): number {
    const lost = Math.ceil(this.collected * lossFraction);
    this.collected = Math.max(0, this.collected - lost);
    return lost;
  }

  get supplies(): number {
    return this.collected;
  }
}
