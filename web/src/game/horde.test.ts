import { describe, expect, it } from "vitest";
import { Horde } from "./horde";

describe("Horde", () => {
  it("startet bei Ruhe-Abstand mit Bedrohungsstufe 'ruhe'", () => {
    const horde = new Horde();
    expect(horde.gapM).toBe(50);
    expect(horde.threatLevel).toBe("ruhe");
  });

  it("Abstand waechst, wenn der Spieler schneller ist als die Horde", () => {
    const horde = new Horde();
    horde.update(1, 10, 5); // +5 km/h Differenz = ~1.39 m/s * 1s
    expect(horde.gapM).toBeGreaterThan(50);
  });

  it("Abstand schrumpft, wenn die Horde schneller ist als der Spieler", () => {
    const horde = new Horde({ calmGapM: 50 });
    horde.gapM = 50;
    horde.update(1, 5, 10);
    expect(horde.gapM).toBeLessThan(50);
  });

  it("wird nie kleiner als 0 oder groesser als maxGapM", () => {
    const horde = new Horde({ maxGapM: 80 });
    horde.gapM = 1;
    horde.update(100, 20, 0); // riesige Differenz, viel Zeit
    expect(horde.gapM).toBeLessThanOrEqual(80);

    horde.gapM = 79;
    horde.update(100, 0, 20);
    expect(horde.gapM).toBeGreaterThanOrEqual(0);
  });

  it("Fail-State ist ein Soft-Reset, nicht 'gapM bleibt 0'", () => {
    const horde = new Horde({ chaseGapM: 25 });
    horde.gapM = 2;
    const { caught } = horde.update(10, 0, 20); // Horde holt auf und ueberholt
    expect(caught).toBe(true);
    expect(horde.gapM).toBe(25);
  });

  it("leitet alle vier Bedrohungsstufen korrekt aus dem Abstand ab", () => {
    const horde = new Horde({ calmGapM: 50, chaseGapM: 25, graspGapM: 8 });
    horde.gapM = 60;
    expect(horde.threatLevel).toBe("ruhe");
    horde.gapM = 40;
    expect(horde.threatLevel).toBe("gewittert");
    horde.gapM = 15;
    expect(horde.threatLevel).toBe("verfolgung");
    horde.gapM = 3;
    expect(horde.threatLevel).toBe("griffweite");
  });
});
