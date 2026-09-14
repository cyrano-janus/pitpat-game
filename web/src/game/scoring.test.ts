import { describe, expect, it } from "vitest";
import { SessionTracker } from "./scoring";

describe("SessionTracker", () => {
  it("merkt sich die hoechste erreichte Bedrohungsstufe", () => {
    const tracker = new SessionTracker();
    tracker.noteThreatLevel("gewittert");
    tracker.noteThreatLevel("ruhe");
    tracker.noteThreatLevel("verfolgung");
    const summary = tracker.summarize(100, 2);
    expect(summary.maxThreatLevel).toBe("verfolgung");
  });

  it("zaehlt Catches und verlorene Supplies", () => {
    const tracker = new SessionTracker();
    tracker.noteCatch(3);
    tracker.noteCatch(2);
    const summary = tracker.summarize(500, 10);
    expect(summary.timesCaught).toBe(2);
    expect(summary.suppliesLostToCatches).toBe(5);
  });

  it("uebernimmt Distanz und gesammelte Supplies unveraendert", () => {
    const tracker = new SessionTracker();
    const summary = tracker.summarize(1234, 7);
    expect(summary.distanceM).toBe(1234);
    expect(summary.suppliesCollected).toBe(7);
  });
});
