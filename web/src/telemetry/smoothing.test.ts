import { describe, expect, it } from "vitest";
import { SpeedSmoother } from "./smoothing";
import type { TelemetrySample } from "./types";

function sample(speedKmh: number): TelemetrySample {
  return {
    t: 0,
    speedKmh,
    beltSeconds: 0,
    distanceM: 0,
    steps: 0,
    calories: 0,
    state: "running",
  };
}

describe("SpeedSmoother", () => {
  it("startet bei 0", () => {
    const smoother = new SpeedSmoother();
    expect(smoother.smoothedValueKmh).toBe(0);
  });

  it("ignoriert Aenderungen innerhalb der Totzone", () => {
    const smoother = new SpeedSmoother(8, 0.1);
    smoother.onSample(sample(0.05));
    smoother.update(1 / 60);
    expect(smoother.smoothedValueKmh).toBe(0);
  });

  it("naehert sich dem Rohwert ueber mehrere Schritte an, ohne zu ueberschiessen", () => {
    const smoother = new SpeedSmoother(8, 0.05);
    smoother.onSample(sample(5.0));
    let value = 0;
    for (let i = 0; i < 300; i++) {
      value = smoother.update(1 / 60);
    }
    expect(value).toBeCloseTo(5.0, 1);
  });

  it("reagiert auf einen Sprint (5 -> 12 km/h) innerhalb von unter einer Sekunde spuerbar", () => {
    const smoother = new SpeedSmoother(8, 0.05);
    smoother.onSample(sample(5.0));
    for (let i = 0; i < 120; i++) smoother.update(1 / 60);

    smoother.onSample(sample(12.0));
    let value = smoother.smoothedValueKmh;
    for (let i = 0; i < 60; i++) {
      value = smoother.update(1 / 60);
    }
    // Nach 1s sollte der Grossteil der Differenz aufgeholt sein.
    expect(value).toBeGreaterThan(11.0);
  });
});
