/**
 * Kleine Bausteine fuer prozedural erzeugte PLATZHALTER-Klaenge.
 *
 * WICHTIG: Das ist kein Sounddesign, sondern Web-Audio-Synthese aus dem
 * Nichts, damit die Mixing-/Ducking-/Spatial-Mechanik (mixer.ts, spatial.ts)
 * ueberhaupt hoerbar testbar ist, bevor echte CC0-Audio-Assets eingebunden
 * werden (siehe docs/PLAN.md, Asset-Strategie §2 - dort bisher nur fuer
 * Meshes/Texturen beschrieben, gilt sinngemaess auch fuer Audio).
 */

export function createNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function createNoiseLoopSource(ctx: AudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}
