import type { SampleHandler, TelemetrySource } from "./types";

/**
 * Tastatursteuerung statt Laufband: Pfeil hoch/runter aendert km/h.
 * Erlaubt komplette Spielentwicklung am Schreibtisch (docs/PLAN.md §3).
 */
export class SimSource implements TelemetrySource {
  readonly name = "sim";

  private speedKmh = 0;
  private distanceM = 0;
  private startTime = 0;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(
    private readonly hz = 4,
    private readonly stepKmh = 0.5,
    private readonly maxKmh = 12,
  ) {}

  start(onSample: SampleHandler): void {
    this.startTime = performance.now() / 1000;
    this.distanceM = 0;
    this.speedKmh = 0;

    this.keydownHandler = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") {
        this.speedKmh = Math.min(this.maxKmh, this.speedKmh + this.stepKmh);
      } else if (e.key === "ArrowDown") {
        this.speedKmh = Math.max(0, this.speedKmh - this.stepKmh);
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", this.keydownHandler);

    const dt = 1 / this.hz;
    this.intervalId = setInterval(() => {
      const now = performance.now() / 1000;
      this.distanceM += (this.speedKmh / 3.6) * dt;
      onSample({
        t: now,
        speedKmh: this.speedKmh,
        beltSeconds: now - this.startTime,
        distanceM: this.distanceM,
        steps: 0,
        calories: 0,
        state: this.speedKmh > 0 ? "running" : "stopped",
      });
    }, dt * 1000);
  }

  stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.keydownHandler) {
      window.removeEventListener("keydown", this.keydownHandler);
      this.keydownHandler = null;
    }
  }
}
