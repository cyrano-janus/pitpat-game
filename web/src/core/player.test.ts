import { describe, expect, it } from "vitest";
import { Player } from "./player";

describe("Player", () => {
  it("bewegt sich nicht bei 0 km/h", () => {
    const player = new Player();
    player.update(1, 0);
    expect(player.distanceM).toBe(0);
  });

  it("integriert km/h korrekt zu Metern", () => {
    const player = new Player();
    // 3.6 km/h = 1 m/s
    player.update(1, 3.6);
    expect(player.distanceM).toBeCloseTo(1, 6);
  });

  it("akkumuliert ueber mehrere Schritte", () => {
    const player = new Player();
    for (let i = 0; i < 60; i++) {
      player.update(1 / 60, 3.6);
    }
    expect(player.distanceM).toBeCloseTo(1, 3);
  });
});
