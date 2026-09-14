import { describe, expect, it } from "vitest";
import { ROUTE_FIXTURE } from "./fixture";
import { RouteFormatError, validateRouteFile } from "./validate";

/**
 * Tiefe Kopie, damit jeder Test genau EINEN Fehler in eine sonst gueltige
 * Datei einbaut und die Tests sich nicht gegenseitig beeinflussen.
 */
function broken(mutate: (f: any) => void): unknown {
  const f = structuredClone(ROUTE_FIXTURE) as any;
  mutate(f);
  return f;
}

describe("validateRouteFile - die gueltige Fixture", () => {
  it("laesst eine korrekte Datei durch", () => {
    const f = validateRouteFile(structuredClone(ROUTE_FIXTURE), "fixture.ts");
    // Von Hand nachrechenbar: Quadrat mit 100 m Kante.
    expect(f.axis.totalLengthM).toBeCloseTo(400, 6);
    expect(f.axis.signedAreaM2).toBeCloseTo(10000, 6);
    expect(f.axis.cumulativeCm).toEqual([0, 10000, 20000, 30000]);
    expect(f.landmarks.map((l) => l.name)).toEqual(["Konzertmuschel", "Weiher"]);
  });
});

// Ab hier die Gegenproben: "Wer einen Waechter baut, schaltet ihn einmal aus
// und sieht nach, ob er anschlaegt." Jeder Test macht genau einen Fehler in
// eine sonst gueltige Datei.
describe("validateRouteFile - Gegenproben", () => {
  it("faellt auf, wenn die Namensnennung fehlt", () => {
    expect(() => validateRouteFile(broken((f) => (f.attribution.text = "  ")), "x")).toThrow(
      /Namensnennung fehlt/,
    );
  });

  it("faellt auf, wenn die Lizenzangabe nicht ODbL ist", () => {
    expect(() => validateRouteFile(broken((f) => (f.attribution.licence = "CC0")), "x")).toThrow(
      /licence/,
    );
  });

  it("faellt auf, wenn totalLengthM nicht zur Geometrie passt", () => {
    // Das ist der wichtigste Waechter: eine falsche Rundenlaenge laeuft im
    // Spiel langsam gegen die Geometrie und faellt sonst erst nach Minuten
    // als Versatz auf.
    expect(() => validateRouteFile(broken((f) => (f.axis.totalLengthM = 380)), "x")).toThrow(
      /Abweichung/,
    );
  });

  it("erkennt, wenn das Schlusssegment beim Erzeugen vergessen wurde", () => {
    // 300 statt 400 m ist genau der Fehler "Umfang ohne das implizite
    // Segment vom letzten zum ersten Punkt".
    expect(() => validateRouteFile(broken((f) => (f.axis.totalLengthM = 300)), "x")).toThrow(
      /Abweichung/,
    );
  });

  it("faellt auf, wenn Koordinaten keine ganzen Zentimeter sind", () => {
    expect(() => validateRouteFile(broken((f) => (f.axis.points[2] = 10000.5)), "x")).toThrow(
      /keine ganze Zahl/,
    );
  });

  it("faellt auf, wenn die Bogenlaenge nicht monoton ist", () => {
    expect(() => validateRouteFile(broken((f) => (f.axis.cumulativeCm[2] = 5000)), "x")).toThrow(
      /nicht streng monoton/,
    );
  });

  it("faellt auf, wenn cumulativeCm nicht bei 0 beginnt", () => {
    expect(() => validateRouteFile(broken((f) => (f.axis.cumulativeCm[0] = 17)), "x")).toThrow(
      /nicht 0/,
    );
  });

  it("faellt auf, wenn Landmarken nicht sortiert sind", () => {
    expect(() =>
      validateRouteFile(
        broken((f) => f.landmarks.reverse()),
        "x",
      ),
    ).toThrow(/nicht nach sM sortiert/);
  });

  it("faellt auf, wenn eine Landmarke hinter dem Rundenende liegt", () => {
    expect(() => validateRouteFile(broken((f) => (f.landmarks[1].sM = 500)), "x")).toThrow(
      /ausserhalb/,
    );
  });

  it("faellt auf, wenn ein Dreieck ausserhalb des Umrisses zeigt", () => {
    expect(() => validateRouteFile(broken((f) => (f.areas[0].triangles[0] = 99)), "x")).toThrow(
      /ausserhalb des Umrisses/,
    );
  });

  it("weist eine offene Strecke ab", () => {
    expect(() => validateRouteFile(broken((f) => (f.axis.closed = false)), "x")).toThrow(
      /nur Rundkurse/,
    );
  });

  it("nennt in der Meldung immer die Quelle", () => {
    try {
      validateRouteFile({}, "wiesbaden-kurpark.json");
      throw new Error("haette werfen muessen");
    } catch (e) {
      expect(e).toBeInstanceOf(RouteFormatError);
      expect((e as Error).message).toContain("wiesbaden-kurpark.json");
    }
  });
});
