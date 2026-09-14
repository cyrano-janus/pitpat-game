import type { ThreatLevel } from "../core/threat";

export interface SessionSummary {
  distanceM: number;
  durationS: number;
  suppliesCollected: number;
  suppliesLostToCatches: number;
  maxThreatLevel: ThreatLevel;
  timesCaught: number;
}

const THREAT_RANK: Record<ThreatLevel, number> = {
  ruhe: 0,
  gewittert: 1,
  verfolgung: 2,
  griffweite: 3,
};

/** Sammelt die Kennzahlen einer laufenden Session fuer die spaetere Speicherung. */
export class SessionTracker {
  private readonly startTime = performance.now() / 1000;
  private maxThreatLevel: ThreatLevel = "ruhe";
  private suppliesLostToCatches = 0;
  private timesCaught = 0;

  noteThreatLevel(level: ThreatLevel): void {
    if (THREAT_RANK[level] > THREAT_RANK[this.maxThreatLevel]) {
      this.maxThreatLevel = level;
    }
  }

  noteCatch(suppliesLost: number): void {
    this.timesCaught += 1;
    this.suppliesLostToCatches += suppliesLost;
  }

  summarize(distanceM: number, suppliesCollected: number): SessionSummary {
    return {
      distanceM,
      durationS: performance.now() / 1000 - this.startTime,
      suppliesCollected,
      suppliesLostToCatches: this.suppliesLostToCatches,
      maxThreatLevel: this.maxThreatLevel,
      timesCaught: this.timesCaught,
    };
  }
}
