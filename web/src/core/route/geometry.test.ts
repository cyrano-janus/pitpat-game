import { describe, expect, it } from "vitest";
import { resampleClosed, ringLength, roundCorners, signedArea, smoothClosed } from "./geometry";

/** Quadrat 10x10, gegen den Uhrzeigersinn in (x, z). */
const SQUARE = [0, 0, 10, 0, 10, 10, 0, 10];

describe("ringLength", () => {
  it("zaehlt das implizite Schlusssegment mit", () => {
    // Ohne Schlusssegment waeren es nur 30 - genau der Fehler, den das
    // implizite Schliessen verhindern soll.
    expect(ringLength(SQUARE)).toBeCloseTo(40, 9);
  });
});

describe("signedArea", () => {
  it("liefert die Flaeche mit Vorzeichen der Umlaufrichtung", () => {
    expect(signedArea(SQUARE)).toBeCloseTo(100, 9);
  });

  it("dreht das Vorzeichen bei umgekehrter Umlaufrichtung", () => {
    const reversed: number[] = [];
    for (let i = SQUARE.length / 2 - 1; i >= 0; i--) {
      reversed.push(SQUARE[2 * i], SQUARE[2 * i + 1]);
    }
    expect(signedArea(reversed)).toBeCloseTo(-100, 9);
  });
});

describe("resampleClosed", () => {
  it("trifft Stuetzpunkte exakt und interpoliert dazwischen linear", () => {
    const r = resampleClosed(SQUARE, 40); // Umfang 40 => Schritt exakt 1 m
    expect(r.totalLengthM).toBeCloseTo(40, 9);
    expect(r.x[0]).toBeCloseTo(0, 9);
    expect(r.z[0]).toBeCloseTo(0, 9);
    // 10 m entlang der ersten Kante = genau die naechste Ecke
    expect(r.x[10]).toBeCloseTo(10, 9);
    expect(r.z[10]).toBeCloseTo(0, 9);
    // 15 m = Mitte der zweiten Kante
    expect(r.x[15]).toBeCloseTo(10, 9);
    expect(r.z[15]).toBeCloseTo(5, 9);
  });

  it("haelt den Abstand zwischen Nachbarn konstant", () => {
    const r = resampleClosed(SQUARE, 37); // Anzahl teilt die Kantenlaenge nicht
    const step = r.totalLengthM / 37;
    for (let i = 0; i < 37; i++) {
      const j = (i + 1) % 37;
      const d = Math.hypot(r.x[j] - r.x[i], r.z[j] - r.z[i]);
      // Sehne statt Bogen: an den Ecken ist sie kuerzer als der Schritt,
      // aber nie laenger - und auf den Geraden exakt gleich.
      expect(d).toBeLessThanOrEqual(step + 1e-9);
    }
  });
});

describe("roundCorners", () => {
  it("laesst eine Gerade unangetastet", () => {
    // Drei kollineare Punkte plus Rueckweg: die kollineare Ecke darf keine
    // zusaetzlichen Punkte bekommen, sonst beult die Verrundung Geraden aus.
    const line = [0, 0, 10, 0, 20, 0, 20, 5];
    const out = roundCorners(line, 2);
    const straightUntouched = out.some((_, i) => i % 2 === 0 && out[i] === 10 && out[i + 1] === 0);
    expect(straightUntouched).toBe(true);
  });

  it("ersetzt eine scharfe Ecke durch mehrere Punkte", () => {
    const out = roundCorners(SQUARE, 2);
    expect(out.length / 2).toBeGreaterThan(SQUARE.length / 2);
  });

  it("begrenzt den Radius auf die halbe Nachbarkante", () => {
    // Radius 100 auf einem 10er-Quadrat: ohne Begrenzung wuerde der Bogen
    // die Nachbarecken ueberrennen und der Ring sich ueberschlagen.
    const out = roundCorners(SQUARE, 100);
    expect(Number.isFinite(ringLength(out))).toBe(true);
    for (let i = 0; i < out.length; i += 2) {
      expect(out[i]).toBeGreaterThanOrEqual(-1e-6);
      expect(out[i]).toBeLessThanOrEqual(10 + 1e-6);
      expect(out[i + 1]).toBeGreaterThanOrEqual(-1e-6);
      expect(out[i + 1]).toBeLessThanOrEqual(10 + 1e-6);
    }
  });
});

describe("smoothClosed", () => {
  it("glaettet ueber den Ringschluss hinweg", () => {
    // Alle Punkte 0 ausser einem Ausschlag GENAU am Index 0. Waere der
    // Filter nicht zyklisch, bliebe der Ausschlag am Ringschluss stehen -
    // und dort ruckt es dann bei jedem Rundenwechsel.
    const n = 16;
    const x = new Float64Array(n);
    const z = new Float64Array(n);
    x[0] = 8;
    const out = smoothClosed(x, z, 2, 1);
    expect(out.x[0]).toBeLessThan(8);
    // Der Ausschlag muss sich nach BEIDEN Seiten verteilt haben.
    expect(out.x[1]).toBeGreaterThan(0);
    expect(out.x[n - 1]).toBeGreaterThan(0);
    expect(out.x[n - 1]).toBeCloseTo(out.x[1], 9);
  });

  it("erhaelt den Schwerpunkt", () => {
    const n = 16;
    const x = new Float64Array(n);
    const z = new Float64Array(n);
    x[0] = 8;
    const before = x.reduce((a, b) => a + b, 0);
    const out = smoothClosed(x, z, 3, 2);
    const after = out.x.reduce((a, b) => a + b, 0);
    expect(after).toBeCloseTo(before, 9);
  });
});
