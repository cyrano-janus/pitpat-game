import { createNoiseBuffer, createNoiseLoopSource } from "./synth";

/**
 * "Die Horde ist ein Klang, kein Mesh" (docs/PLAN.md §4) - positionaler
 * Sound von hinten, lauter je kleiner der Abstand. Prozedurale
 * Platzhalter-Synthese (siehe synth.ts), kein echtes Sounddesign.
 */
export class HordeAudio {
  private readonly panner: PannerNode;
  private readonly gain: GainNode;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.panner = ctx.createPanner();
    this.panner.panningModel = "HRTF";
    this.panner.distanceModel = "inverse";
    this.panner.refDistance = 3;

    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.panner.connect(this.gain).connect(destination);

    const buffer = createNoiseBuffer(ctx, 3);
    const source = createNoiseLoopSource(ctx, buffer);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 400;
    source.connect(filter).connect(this.panner);
    source.start();
  }

  /** Kameraposition (Weltkoordinate, Meter) und Abstand zur Horde. */
  update(ctx: AudioContext, cameraZ: number, gapM: number, maxGapM: number): void {
    // Die Horde sitzt immer "hinter" der Kamera auf der Z-Achse (fixe,
    // vorwaerts gerichtete Kamera - siehe render/camera.ts).
    this.panner.positionX.value = 0;
    this.panner.positionY.value = 1.5;
    this.panner.positionZ.value = cameraZ - Math.max(gapM, 1);

    const proximity = 1 - Math.min(gapM / maxGapM, 1);
    this.gain.gain.setTargetAtTime(0.05 + proximity * 0.55, ctx.currentTime, 0.3);
  }
}
