import { describe, expect, it } from "vitest";
import { Director } from "./director";

describe("Director", () => {
  it("startet in der Calm-Phase mit reduziertem Tempo", () => {
    const director = new Director({}, () => 0); // random=0 -> kuerzeste Range-Dauer
    const hordeSpeed = director.update(0.1, 10);
    expect(director.currentPhase).toBe("calm");
    expect(hordeSpeed).toBeCloseTo(10 * 0.65, 5);
  });

  it("wechselt nach Ablauf der Phasendauer zu chase", () => {
    const director = new Director(
      { calmDurationRangeS: [1, 1], chaseDurationRangeS: [10, 10] },
      () => 0,
    );
    director.update(0.5, 10);
    expect(director.currentPhase).toBe("calm");
    director.update(0.6, 10); // ueberschreitet die 1s Calm-Dauer
    expect(director.currentPhase).toBe("chase");
  });

  it("haelt in der Chase-Phase eine Mindestgeschwindigkeit, auch wenn der Spieler steht", () => {
    const director = new Director(
      { calmDurationRangeS: [0, 0], chaseFloorKmh: 3 },
      () => 0,
    );
    director.update(0.1, 0); // erzwingt sofortigen Wechsel zu chase
    const hordeSpeed = director.update(0.1, 0);
    expect(hordeSpeed).toBeGreaterThanOrEqual(3);
  });

  it("ist in der Chase-Phase schneller als der Spieler (chaseSpeedFactor > 1)", () => {
    const director = new Director(
      { calmDurationRangeS: [0, 0], chaseSpeedFactor: 1.08 },
      () => 0,
    );
    director.update(0.1, 10);
    const hordeSpeed = director.update(0.1, 10);
    expect(hordeSpeed).toBeCloseTo(10 * 1.08, 5);
  });
});
