import type { RunningState, SampleHandler, TelemetrySource } from "./types";

interface ReplayRow {
  timestampMs: number;
  state: RunningState;
  speedKmh: number;
  distanceM: number;
  caloriesKcal: number;
  durationMs: number;
}

export function parseState(raw: string): RunningState {
  switch (raw.toUpperCase()) {
    case "STARTING":
      return "starting";
    case "RUNNING":
      return "running";
    case "PAUSED":
      return "paused";
    default:
      return "stopped";
  }
}

/** Parst das von recorder.py geschriebene CSV-Format (siehe bridge/src/deadrun_bridge/recorder.py). */
export function parseCsv(text: string): ReplayRow[] {
  const lines = text.trim().split("\n");
  const rows: ReplayRow[] = [];
  // Header ueberspringen (Zeile 0): zeitpunkt,running_state,geschwindigkeit_kmh,...
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split(",");
    const [zeitpunkt, runningState, speedKmh, , distanzM, kalorien, laufzeitMs] = cols;
    rows.push({
      timestampMs: Date.parse(zeitpunkt),
      state: parseState(runningState),
      speedKmh: Number(speedKmh),
      distanceM: Number(distanzM),
      caloriesKcal: Number(kalorien),
      durationMs: Number(laufzeitMs),
    });
  }
  return rows;
}

/**
 * Spielt eine echte, aufgezeichnete Session ab (CSV im recorder.py-Format).
 * Erlaubt Entwicklung/Verifikation ohne Laufband, siehe docs/PLAN.md §3.
 */
export class ReplaySource implements TelemetrySource {
  readonly name = "replay";
  private timeoutId: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(
    private readonly csvUrl: string,
    private readonly speedFactor = 1,
    private readonly loop = true,
  ) {}

  async start(onSample: SampleHandler): Promise<void> {
    this.stopped = false;
    const response = await fetch(this.csvUrl);
    if (!response.ok) {
      throw new Error(`Konnte Replay-CSV nicht laden: ${this.csvUrl} (${response.status})`);
    }
    const rows = parseCsv(await response.text());
    if (rows.length === 0) {
      console.warn("Replay-CSV ist leer:", this.csvUrl);
      return;
    }

    let previousTimestampMs: number | null = null;

    const playRow = (index: number): void => {
      if (this.stopped) return;

      if (index >= rows.length) {
        if (this.loop) {
          previousTimestampMs = null;
          this.timeoutId = setTimeout(() => playRow(0), 0);
        }
        return;
      }

      const row = rows[index];
      onSample({
        t: performance.now() / 1000,
        speedKmh: row.speedKmh,
        beltSeconds: row.durationMs / 1000,
        distanceM: row.distanceM,
        steps: 0,
        calories: row.caloriesKcal,
        state: row.state,
      });

      const delayMs =
        previousTimestampMs === null
          ? 0
          : Math.max(0, (row.timestampMs - previousTimestampMs) / this.speedFactor);
      previousTimestampMs = row.timestampMs;

      this.timeoutId = setTimeout(() => playRow(index + 1), delayMs);
    };

    playRow(0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }
}
