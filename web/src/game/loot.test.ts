import { describe, expect, it } from "vitest";
import { LootTracker } from "./loot";

describe("LootTracker", () => {
  it("sammelt nichts vor der ersten Meilenstein-Distanz", () => {
    const loot = new LootTracker(50);
    loot.update(49, "ruhe");
    expect(loot.supplies).toBe(0);
  });

  it("sammelt ein Supply pro Meilenstein", () => {
    const loot = new LootTracker(50);
    loot.update(50, "ruhe");
    expect(loot.supplies).toBe(1);
    loot.update(120, "ruhe");
    expect(loot.supplies).toBe(2);
  });

  it("sammelt nichts in Griffweite", () => {
    const loot = new LootTracker(50);
    loot.update(200, "griffweite");
    expect(loot.supplies).toBe(0);
  });

  it("verliert bei onCaught einen Teil der Supplies, nicht alles", () => {
    const loot = new LootTracker(10);
    loot.update(100, "ruhe"); // 10 Supplies
    const lost = loot.onCaught(0.4);
    expect(lost).toBe(4);
    expect(loot.supplies).toBe(6);
  });
});
