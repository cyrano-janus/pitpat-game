import type { DefaultRenderingPipeline, Scene, UniversalCamera } from "@babylonjs/core";
import { Color4 } from "@babylonjs/core";
import type { ThreatLevel } from "../core/threat";

/**
 * Bildseitige Eskalation nach Bedrohungsstufe (docs/PLAN.md §4, Tabelle
 * "Bedrohung in vier Stufen"). Weiche Uebergaenge per Lerp statt hartem
 * Umschalten - "die Kamera atmet", kein Springen zwischen Stufen.
 */
interface VisualParams {
  fogDensity: number;
  vignetteWeight: number;
  vignetteColor: Color4;
  fov: number;
}

/**
 * Die Sichtweite folgt aus der Nebeldichte: bei EXP2 faellt die
 * Durchlaessigkeit mit exp(-(d*dichte)^2), praktisch ist bei rund 3/dichte
 * Schluss. 0,03 hiess also ~100 m - und damit blieben auf einer echten
 * Strecke saemtliche Gebaeude unsichtbar, die im Median 122 m seitlich
 * stehen. Man lief durch Schwaerze und erkannte den Ort nicht wieder.
 *
 * Die Werte sind deshalb geoeffnet, die Eskalation in ihrer Form erhalten:
 * Ruhe ~170 m, Griffweite ~90 m. Der Nebel wird damit selbst zur Anzeige.
 *
 * ACHTUNG: Diese Presets ueberschreiben scene.fogDensity in JEDEM Bild. Wer
 * die Sichtweite aendern will, aendert sie hier - eine Zuweisung in
 * gameScene.ts bliebe wirkungslos.
 */
const PRESETS: Record<ThreatLevel, VisualParams> = {
  ruhe: { fogDensity: 0.018, vignetteWeight: 2.0, vignetteColor: new Color4(0, 0, 0, 1), fov: 1.0 },
  gewittert: { fogDensity: 0.023, vignetteWeight: 2.6, vignetteColor: new Color4(0, 0, 0, 1), fov: 1.02 },
  verfolgung: {
    fogDensity: 0.028,
    vignetteWeight: 3.4,
    vignetteColor: new Color4(0.35, 0.05, 0.05, 1),
    fov: 1.08,
  },
  griffweite: {
    fogDensity: 0.034,
    vignetteWeight: 4.2,
    vignetteColor: new Color4(0.55, 0.05, 0.05, 1),
    fov: 1.16,
  },
};

const LERP_SPEED_PER_SECOND = 2.5;

export class ThreatVisuals {
  private current: VisualParams;
  private breathingPhase = 0;

  constructor(
    private readonly scene: Scene,
    private readonly camera: UniversalCamera,
    private readonly pipeline: DefaultRenderingPipeline,
  ) {
    this.current = { ...PRESETS.ruhe };
    this.applyImmediately(this.current);
  }

  update(dt: number, level: ThreatLevel): void {
    const target = PRESETS[level];
    const alpha = Math.min(1, LERP_SPEED_PER_SECOND * dt);

    this.current.fogDensity = lerp(this.current.fogDensity, target.fogDensity, alpha);
    this.current.vignetteWeight = lerp(this.current.vignetteWeight, target.vignetteWeight, alpha);
    this.current.fov = lerp(this.current.fov, target.fov, alpha);
    this.current.vignetteColor = lerpColor4(this.current.vignetteColor, target.vignetteColor, alpha);

    // "Kamera atmet" - dezente FOV-Oszillation, nur spuerbar ab Verfolgung.
    const breathingStrength = level === "verfolgung" || level === "griffweite" ? 0.01 : 0;
    this.breathingPhase += dt * 1.6;
    const breathing = Math.sin(this.breathingPhase) * breathingStrength;

    this.scene.fogDensity = this.current.fogDensity;
    this.pipeline.imageProcessing.vignetteWeight = this.current.vignetteWeight;
    this.pipeline.imageProcessing.vignetteColor = this.current.vignetteColor;
    this.camera.fov = this.current.fov + breathing;
  }

  private applyImmediately(params: VisualParams): void {
    this.scene.fogDensity = params.fogDensity;
    this.pipeline.imageProcessing.vignetteWeight = params.vignetteWeight;
    this.pipeline.imageProcessing.vignetteColor = params.vignetteColor;
    this.camera.fov = params.fov;
  }
}

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function lerpColor4(a: Color4, b: Color4, alpha: number): Color4 {
  return new Color4(
    lerp(a.r, b.r, alpha),
    lerp(a.g, b.g, alpha),
    lerp(a.b, b.b, alpha),
    lerp(a.a, b.a, alpha),
  );
}
