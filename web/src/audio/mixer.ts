import type { ThreatLevel } from "../core/threat";
import { HordeAudio } from "./spatial";
import { createNoiseBuffer, createNoiseLoopSource } from "./synth";

/**
 * Musik-/Ambience-Layer nach Bedrohungsstufe (docs/PLAN.md §4). Ambient-
 * Drone, Tension-Noise und Herzschlag sind weiterhin prozedural erzeugt -
 * PLATZHALTER, bis echtes Sounddesign entsteht. Die Schritte-Ebene und die
 * beiden UI-Stinger nutzen dagegen echte CC0-Samples von Kenney.nl
 * (public/assets/audio/, siehe dortige License.txt).
 *
 * Browser verlangen eine Nutzer-Geste, bevor Audio spielt - deshalb ist
 * `start()` getrennt vom Constructor und muss aus einem click/keydown-
 * Handler heraus aufgerufen werden.
 */
const FOOTSTEP_URLS = [0, 1, 2, 3, 4].map((i) => `/assets/audio/footsteps/footstep_concrete_00${i}.ogg`);
const UI_CLICK_URL = "/assets/audio/ui/click1.ogg";
const UI_SWITCH_URL = "/assets/audio/ui/switch1.ogg";
interface Layer {
  gain: GainNode;
  targetGainByLevel: Record<ThreatLevel, number>;
}

export class AudioMixer {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly layers: Record<string, Layer> = {};
  private hordeAudio: HordeAudio | null = null;
  private started = false;
  private footstepBuffers: AudioBuffer[] = [];
  private uiClickBuffer: AudioBuffer | null = null;
  private uiSwitchBuffer: AudioBuffer | null = null;

  constructor() {
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.ctx.resume();
    await this.loadOneShotBuffers();
    this.setupAmbientLayer();
    this.setupTensionLayer();
    this.setupFootstepLayer();
    this.setupHeartbeatLayer();
    this.hordeAudio = new HordeAudio(this.ctx, this.master);
  }

  get isStarted(): boolean {
    return this.started;
  }

  setThreatLevel(level: ThreatLevel): void {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    for (const layer of Object.values(this.layers)) {
      layer.gain.gain.cancelScheduledValues(now);
      layer.gain.gain.setTargetAtTime(layer.targetGainByLevel[level], now, 1.2);
    }
    this.playOneShot(this.uiSwitchBuffer, 0.5);
  }

  updateHordePosition(cameraZ: number, gapM: number, maxGapM: number): void {
    this.hordeAudio?.update(this.ctx, cameraZ, gapM, maxGapM);
  }

  /** Kurzer Bestaetigungston, wenn ein Supply gesammelt wurde. */
  playSupplyCollected(): void {
    this.playOneShot(this.uiClickBuffer, 0.4);
  }

  private playOneShot(buffer: AudioBuffer | null, volume: number): void {
    if (!this.started || !buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.master);
    source.start();
  }

  private async loadBuffer(url: string): Promise<AudioBuffer> {
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  private async loadOneShotBuffers(): Promise<void> {
    try {
      const [footsteps, click, switchSound] = await Promise.all([
        Promise.all(FOOTSTEP_URLS.map((url) => this.loadBuffer(url))),
        this.loadBuffer(UI_CLICK_URL),
        this.loadBuffer(UI_SWITCH_URL),
      ]);
      this.footstepBuffers = footsteps;
      this.uiClickBuffer = click;
      this.uiSwitchBuffer = switchSound;
    } catch (error) {
      console.warn("Audio-Samples konnten nicht geladen werden, fahre ohne fort:", error);
    }
  }

  private addLayer(name: string, targetGainByLevel: Record<ThreatLevel, number>): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    this.layers[name] = { gain, targetGainByLevel };
    return gain;
  }

  private setupAmbientLayer(): void {
    const gain = this.addLayer("ambient", {
      ruhe: 0.35,
      gewittert: 0.25,
      verfolgung: 0.15,
      griffweite: 0.08,
    });
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 55;
    osc.connect(gain);
    osc.start();
  }

  private setupTensionLayer(): void {
    const gain = this.addLayer("tension", {
      ruhe: 0,
      gewittert: 0.25,
      verfolgung: 0.4,
      griffweite: 0.5,
    });
    const buffer = createNoiseBuffer(this.ctx);
    const source = createNoiseLoopSource(this.ctx, buffer);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 220;
    filter.Q.value = 0.7;
    source.connect(filter).connect(gain);
    source.start();
  }

  private setupFootstepLayer(): void {
    const gain = this.addLayer("footsteps", {
      ruhe: 0,
      gewittert: 0,
      verfolgung: 0.5,
      griffweite: 0.7,
    });

    const scheduleStep = (): void => {
      if (!this.started) return;
      if (this.footstepBuffers.length > 0 && gain.gain.value > 0.02) {
        const buffer = this.footstepBuffers[Math.floor(Math.random() * this.footstepBuffers.length)];
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);
        source.start();
      }
      setTimeout(scheduleStep, 380 + Math.random() * 80);
    };
    scheduleStep();
  }

  private setupHeartbeatLayer(): void {
    const gain = this.addLayer("heartbeat", {
      ruhe: 0,
      gewittert: 0,
      verfolgung: 0.15,
      griffweite: 0.6,
    });

    const scheduleBeat = (): void => {
      if (!this.started) return;
      const osc = this.ctx.createOscillator();
      const envelope = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 60;
      envelope.gain.setValueAtTime(0, this.ctx.currentTime);
      envelope.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 0.02);
      envelope.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.25);
      osc.connect(envelope).connect(gain);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.3);
      setTimeout(scheduleBeat, 700);
    };
    scheduleBeat();
  }
}
