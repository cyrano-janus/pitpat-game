import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadBaseTotals, loadRecentSessions, saveSession, type SessionRecord } from "./save";

function makeSession(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    endedAt: new Date().toISOString(),
    distanceM: 1000,
    durationS: 600,
    suppliesCollected: 5,
    suppliesLostToCatches: 0,
    maxThreatLevel: "ruhe",
    timesCaught: 0,
    ...overrides,
  };
}

describe("save (IndexedDB)", () => {
  beforeEach(() => {
    // fake-indexeddb haelt State pro Datenbanknamen - fuer isolierte Tests
    // jeweils eine frische Instanz erzwingen.
    indexedDB.deleteDatabase("deadrun");
  });

  it("liefert leere Basis-Totals, wenn noch nie gespeichert wurde", async () => {
    const totals = await loadBaseTotals();
    expect(totals).toEqual({ totalSupplies: 0, totalDistanceM: 0, totalRuns: 0 });
  });

  it("speichert eine Session und aktualisiert die Basis-Totals", async () => {
    await saveSession(makeSession({ distanceM: 1000, suppliesCollected: 5 }));
    const totals = await loadBaseTotals();
    expect(totals).toEqual({ totalSupplies: 5, totalDistanceM: 1000, totalRuns: 1 });
  });

  it("akkumuliert Totals ueber mehrere Sessions", async () => {
    await saveSession(makeSession({ distanceM: 1000, suppliesCollected: 5 }));
    await saveSession(makeSession({ distanceM: 500, suppliesCollected: 3 }));
    const totals = await loadBaseTotals();
    expect(totals).toEqual({ totalSupplies: 8, totalDistanceM: 1500, totalRuns: 2 });
  });

  it("liefert die neuesten Sessions zuerst", async () => {
    await saveSession(makeSession({ distanceM: 100 }));
    await saveSession(makeSession({ distanceM: 200 }));
    await saveSession(makeSession({ distanceM: 300 }));

    const sessions = await loadRecentSessions(10);
    expect(sessions.map((s) => s.distanceM)).toEqual([300, 200, 100]);
  });

  it("begrenzt die Anzahl per limit", async () => {
    for (let i = 0; i < 5; i++) {
      await saveSession(makeSession({ distanceM: i }));
    }
    const sessions = await loadRecentSessions(2);
    expect(sessions).toHaveLength(2);
  });
});
