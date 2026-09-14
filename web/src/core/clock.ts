/**
 * Fester Zeitschritt fuer die Spiellogik, unabhaengig von der Framerate.
 *
 * Der Kernmechanismus (Horde-Abstand, Director-Pacing) soll sich bei einem
 * Framedrop nicht anders verhalten als bei stabilen 60 fps. Deshalb laeuft
 * die Logik in festen Schritten (`stepSeconds`), waehrend das Rendering mit
 * der tatsaechlichen Framerate weiterlaeuft (Babylon ruft `advance()` einmal
 * pro Frame auf, das kann dann 0, 1 oder mehrere Logik-Schritte ausloesen).
 */
export type FixedStepCallback = (dt: number) => void;

export class FixedTimestepClock {
  private accumulator = 0;
  private lastTime: number | null = null;
  private readonly stepSeconds: number;

  constructor(stepsPerSecond = 60) {
    this.stepSeconds = 1 / stepsPerSecond;
  }

  reset(now: number): void {
    this.lastTime = now;
    this.accumulator = 0;
  }

  /**
   * `now` in Sekunden (z. B. performance.now() / 1000). Ruft `step` so oft
   * auf, wie noetig, um die vergangene Zeit in festen Schritten aufzuholen.
   * `maxStepsPerFrame` verhindert eine Todesspirale nach einem langen Freeze
   * (Tab-Wechsel, Debugger-Pause, ...).
   */
  advance(now: number, step: FixedStepCallback, maxStepsPerFrame = 5): void {
    if (this.lastTime === null) {
      this.reset(now);
      return;
    }

    let frameTime = now - this.lastTime;
    this.lastTime = now;
    if (frameTime > 0.25) frameTime = 0.25;
    this.accumulator += frameTime;

    let steps = 0;
    while (this.accumulator >= this.stepSeconds && steps < maxStepsPerFrame) {
      step(this.stepSeconds);
      this.accumulator -= this.stepSeconds;
      steps++;
    }
  }

  /** Bruchteil zwischen zwei fixen Schritten (0..1) - fuer Render-Interpolation. */
  get alpha(): number {
    return this.accumulator / this.stepSeconds;
  }
}
