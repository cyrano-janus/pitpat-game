import { describe, expect, it } from "vitest";
import { parseCsv, parseState } from "./replay";

describe("parseState", () => {
  it("mappt bekannte Zustaende auf lowercase", () => {
    expect(parseState("RUNNING")).toBe("running");
    expect(parseState("STARTING")).toBe("starting");
    expect(parseState("PAUSED")).toBe("paused");
    expect(parseState("STOPPED")).toBe("stopped");
  });

  it("faellt bei unbekannten Werten auf stopped zurueck", () => {
    expect(parseState("WHATEVER")).toBe("stopped");
  });
});

describe("parseCsv", () => {
  const csv = [
    "zeitpunkt,running_state,geschwindigkeit_kmh,ziel_geschwindigkeit_kmh,distanz_m,kalorien_kcal,laufzeit_ms,herzfrequenz,cycle_id,checksum_valid,rohbytes",
    "2026-08-25T12:30:35,RUNNING,1.000,1.000,0,0,0,0,116,True,68340003",
    "2026-08-25T12:30:36,RUNNING,2.000,2.000,14,0,27000,0,116,True,68340003",
  ].join("\n");

  it("parst Zeilen unter Auslassung des Headers", () => {
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
  });

  it("mappt die Spalten korrekt", () => {
    const [, second] = parseCsv(csv);
    expect(second.speedKmh).toBe(2.0);
    expect(second.distanceM).toBe(14);
    expect(second.durationMs).toBe(27000);
    expect(second.state).toBe("running");
  });
});
