/**
 * Gemeinsame Schnittstelle fuer alle Telemetrie-Quellen (docs/PLAN.md §3).
 * Das Spiel weiss nicht, ob die Daten vom echten Laufband, aus einer
 * Aufzeichnung oder von der Tastatur kommen - es kennt nur `TelemetrySample`.
 */

export type RunningState = "starting" | "running" | "paused" | "stopped";

export interface TelemetrySample {
  /** Sekunden, lokale Client-Uhr (performance.now()/1000) beim Empfang. */
  t: number;
  speedKmh: number;
  beltSeconds: number;
  distanceM: number;
  steps: number;
  calories: number;
  state: RunningState;
}

export type SampleHandler = (sample: TelemetrySample) => void;

export interface TelemetrySource {
  readonly name: string;
  start(onSample: SampleHandler): void | Promise<void>;
  stop(): void;
}
