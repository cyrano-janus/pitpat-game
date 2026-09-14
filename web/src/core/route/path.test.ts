import { describe, expect, it } from "vitest";
import { RoutePath, wrapPi } from "./path";

/** Kreis mit bekanntem Radius, gegen den Uhrzeigersinn in (x, z). */
function circle(radiusM: number, points: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < points; i++) {
    const a = (2 * Math.PI * i) / points;
    out.push(radiusM * Math.cos(a), radiusM * Math.sin(a));
  }
  return out;
}

/** Quadrat mit scharfen 90-Grad-Ecken. */
function square(sideM: number): number[] {
  return [0, 0, sideM, 0, sideM, sideM, 0, sideM];
}

/** Groesster Richtungssprung zwischen zwei benachbarten Abtastpunkten. */
function maxHeadingStep(path: RoutePath): number {
  let worst = 0;
  const n = path.sampleCount;
  for (let i = 0; i < n; i++) {
    const a = path.sampleAt(i * path.stepM).headingRad;
    const b = path.sampleAt(((i + 1) % n) * path.stepM).headingRad;
    worst = Math.max(worst, Math.abs(wrapPi(b - a)));
  }
  return worst;
}

describe("RoutePath - Bogenlaenge", () => {
  const path = RoutePath.fromCenterline(circle(100, 720));

  it("trifft den Umfang des Kreises", () => {
    expect(path.lapLengthM).toBeCloseTo(2 * Math.PI * 100, -1); // Glaettung schrumpft den Kreis um ~0,42 m, siehe smoothClosed()
  });

  it("haelt den Abtastschritt konstant und teilt die Runde exakt", () => {
    expect(path.stepM * path.sampleCount).toBeCloseTo(path.lapLengthM, 9);
  });

  it("liefert Punkte auf dem Kreis", () => {
    for (let s = 0; s < path.lapLengthM; s += 17) {
      const p = path.sampleAt(s);
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(100, 0);
    }
  });
});

describe("RoutePath - Rundenlogik", () => {
  const path = RoutePath.fromCenterline(circle(50, 360));

  it("Rundenanfang und Rundenende sind derselbe Ort", () => {
    const a = path.sampleAt(0);
    const b = path.sampleAt(path.lapLengthM);
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.z).toBeCloseTo(a.z, 9);
    // Auch die Blickrichtung - genau hier wuerde ein nicht-zyklischer
    // Glaettungsfilter einmal pro Runde einen Ruck erzeugen.
    expect(wrapPi(b.headingRad - a.headingRad)).toBeCloseTo(0, 6);
  });

  it("hat an der Naht keinen groesseren Richtungssprung als sonst", () => {
    // sampleAt(0) == sampleAt(lapLengthM) prueft nur das Modulo. Der
    // eigentliche Naht-Test geht UEBER den Ringschluss hinweg.
    //
    // Verglichen wird gegen den MEDIAN der Richtungsaenderung auf der
    // restlichen Strecke, nicht gegen eine feste Schranke. Gemessen an einem
    // Kreis mit Radius 50: ein nicht-zyklischer Glaettungsfilter hebt den
    // Sprung an der Naht von 0,0201 auf 0,0270 rad - beides laege unter
    // jeder plausiblen festen Schranke, das Verhaeltnis 1,00 gegen 1,35
    // trennt dagegen sauber. Und es bleibt gueltig, wenn sich Radius,
    // Schrittweite oder Glaettungsbreite aendern.
    const steps: number[] = [];
    for (let s = 1; s < path.lapLengthM - 1; s += 1) {
      steps.push(
        Math.abs(wrapPi(path.sampleAt(s + 0.5).headingRad - path.sampleAt(s - 0.5).headingRad)),
      );
    }
    steps.sort((a, b) => a - b);
    const median = steps[Math.floor(steps.length / 2)];

    const seam = Math.abs(
      wrapPi(path.sampleAt(0.5).headingRad - path.sampleAt(path.lapLengthM - 0.5).headingRad),
    );
    expect(seam).toBeLessThan(median * 1.2);
  });

  it("rechnet negative Distanzen auf den Ring zurueck", () => {
    const a = path.sampleAt(-10);
    const b = path.sampleAt(path.lapLengthM - 10);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.z).toBeCloseTo(b.z, 9);
  });

  it("zaehlt Runden ab, statt sie aufzusummieren", () => {
    expect(path.lapAt(0)).toBe(0);
    expect(path.lapAt(path.lapLengthM * 0.99)).toBe(0);
    expect(path.lapAt(path.lapLengthM)).toBe(1);
    expect(path.lapAt(path.lapLengthM * 2.5)).toBe(2);
  });

  it("ringDelta nimmt den kurzen Weg ueber den Rundenschluss", () => {
    const L = path.lapLengthM;
    expect(path.ringDelta(L - 5, 5)).toBeCloseTo(10, 6);
    expect(path.ringDelta(5, L - 5)).toBeCloseTo(-10, 6);
  });
});

describe("RoutePath - Blickrichtung", () => {
  it("dreht sich ueber die Runde um genau 2pi", () => {
    const path = RoutePath.fromCenterline(circle(100, 720));
    let total = 0;
    const n = path.sampleCount;
    for (let i = 0; i < n; i++) {
      const a = path.sampleAt(i * path.stepM).headingRad;
      const b = path.sampleAt(((i + 1) % n) * path.stepM).headingRad;
      total += wrapPi(b - a);
    }
    expect(Math.abs(total)).toBeCloseTo(2 * Math.PI, 3);
  });

  it("0 bedeutet Blick nach +Z, wie bei der geraden Strecke", () => {
    // Langes Rechteck: auf der langen Kante von (0,0) nach (0,200) laeuft
    // die Achse in +Z, dort muss das Heading ~0 sein.
    const rect = [0, 0, 0, 200, 20, 200, 20, 0];
    const path = RoutePath.fromCenterline(rect, { minCornerRadiusM: 5 });
    const p = path.sampleAt(100); // Mitte der ersten langen Kante
    expect(Math.abs(wrapPi(p.headingRad))).toBeLessThan(0.05);
  });
});

describe("RoutePath - Eckenverrundung (der Kurven-Ruck)", () => {
  // Das ist der eigentliche Regressionstest: eine ungeglaettete 90-Grad-Ecke
  // erzeugt einen Richtungssprung, der beim Laufen als Stoss ankommt.
  const sharp = RoutePath.fromCenterline(square(100), {
    minCornerRadiusM: 0.01,
    smoothingPasses: 0,
  });
  const rounded = RoutePath.fromCenterline(square(100), { minCornerRadiusM: 10 });

  it("ohne Verrundung springt die Richtung sichtbar", () => {
    // Gegenprobe: der Waechter muss anschlagen, wenn man ihn abschaltet.
    expect(maxHeadingStep(sharp)).toBeGreaterThan(0.3);
  });

  it("mit Verrundung bleibt der Sprung unter dem Schritt/Radius-Verhaeltnis", () => {
    // Auf einem Bogen mit Radius r aendert sich die Richtung um
    // Schritt/r pro Abtastpunkt - bei 1 m und r = 10 also 0,1 rad.
    expect(maxHeadingStep(rounded)).toBeLessThan(0.15);
  });

  it("laesst die Strecke dabei im Wesentlichen gleich lang", () => {
    // Verrundung kuerzt die Ecken ab, darf die Strecke aber nicht verformen.
    expect(rounded.lapLengthM).toBeGreaterThan(370); // 382,8 nach Verrundung, minus Glaettung
    expect(rounded.lapLengthM).toBeLessThan(400);
  });
});

describe("RoutePath - Umlaufrichtung", () => {
  it("merkt sich das Vorzeichen der Flaeche als Spiegelprobe", () => {
    const ccw = RoutePath.fromCenterline(circle(100, 360));
    const pts = circle(100, 360);
    const reversed: number[] = [];
    for (let i = pts.length / 2 - 1; i >= 0; i--) reversed.push(pts[2 * i], pts[2 * i + 1]);
    const cw = RoutePath.fromCenterline(reversed);
    expect(Math.sign(ccw.signedAreaM2)).toBe(-Math.sign(cw.signedAreaM2));
    expect(Math.abs(ccw.signedAreaM2)).toBeCloseTo(Math.PI * 100 * 100, -3);
  });
});

describe("RoutePath - Fehlerfaelle", () => {
  it("weist eine Achse mit weniger als drei Punkten ab", () => {
    expect(() => RoutePath.fromCenterline([0, 0, 1, 1])).toThrow(/mindestens 3 Punkte/);
  });
});
