import { Engine, EngineFactory, SceneInstrumentation } from "@babylonjs/core";
import { AudioMixer } from "./audio/mixer";
import { FixedTimestepClock } from "./core/clock";
import { DebugGraph } from "./core/debugGraph";
import { gameEvents } from "./core/events";
import { Player } from "./core/player";
import { saveSession } from "./core/save";
import type { ThreatLevel } from "./core/threat";
import { Director } from "./game/director";
import { Horde } from "./game/horde";
import { LootTracker } from "./game/loot";
import { SessionTracker } from "./game/scoring";
import { createGameScene } from "./render/gameScene";
import { createPerfBaselineScene } from "./render/scene";
import { ThreatVisuals } from "./render/threatFx";
import { ReplaySource } from "./telemetry/replay";
import { SimSource } from "./telemetry/sim";
import { SpeedSmoother } from "./telemetry/smoothing";
import type { TelemetrySample, TelemetrySource } from "./telemetry/types";
import { WebSocketSource } from "./telemetry/websocket";
import { mountHud } from "./ui/mount";

const HUD_EMIT_INTERVAL_S = 0.1; // 10 Hz reicht fuer Zahlen-Anzeigen, verhindert Re-Render bei 60 fps

/**
 * Telemetrie-Quelle per URL-Parameter waehlbar, z. B.:
 *   ?source=sim                        (Standard - Pfeiltasten hoch/runter)
 *   ?source=replay                     (spielt web/public/recordings/sample_session.csv ab)
 *   ?source=websocket&url=ws://localhost:8765
 * "Eine Einstellung, keine Architekturfrage" - docs/PLAN.md §3.
 */
function createTelemetrySource(): TelemetrySource {
  const params = new URLSearchParams(window.location.search);
  const kind = params.get("source") ?? "sim";

  switch (kind) {
    case "replay":
      return new ReplaySource("/recordings/sample_session.csv", Number(params.get("speed") ?? 1));
    case "websocket":
      return new WebSocketSource(params.get("url") ?? "ws://localhost:8765");
    case "sim":
    default:
      return new SimSource();
  }
}

/** M0-Perf-Baseline (docs/perf.md) - weiterhin per ?scene=perf erreichbar. */
function runPerfMode(engine: Engine, canvas: HTMLCanvasElement, hud: HTMLDivElement): void {
  const { scene, stats } = createPerfBaselineScene(engine, canvas);
  const instrumentation = new SceneInstrumentation(scene);

  engine.runRenderLoop(() => {
    scene.render();
    hud.textContent =
      `[PERF-BASELINE]\n` +
      `fps: ${engine.getFps().toFixed(0)}\n` +
      `draw calls: ${instrumentation.drawCallsCounter.current}\n` +
      `dreiecke (Szene): ~${stats.triangleCount.toLocaleString("de-DE")}\n` +
      `engine: ${engine.getClassName()}`;
  });
}

/** M2-M4: Bewegung, Look und Bedrohung, alle an echte (geglaettete) Telemetrie gekoppelt. */
async function runGameMode(
  engine: Engine,
  hud: HTMLDivElement,
  graphCanvas: HTMLCanvasElement,
  gameHudContainer: HTMLElement,
): Promise<void> {
  const params0 = new URLSearchParams(window.location.search);
  const routeId = params0.get("world") === "route" ? (params0.get("route") ?? undefined) : undefined;
  const { scene, camera, world, pipeline } = await createGameScene(engine, routeId);
  const threatVisuals = new ThreatVisuals(scene, camera, pipeline);

  const params = new URLSearchParams(window.location.search);
  const fastPacing = params.has("fastPacing");

  const player = new Player();
  const smoother = new SpeedSmoother();
  const director = fastPacing
    ? new Director({ calmDurationRangeS: [4, 8], chaseDurationRangeS: [4, 8] })
    : new Director();
  const horde = new Horde();
  const loot = new LootTracker();
  const sessionTracker = new SessionTracker();
  const debugGraph = new DebugGraph(graphCanvas);
  const audioMixer = new AudioMixer();
  let latestSample: TelemetrySample | null = null;
  let previousThreatLevel: ThreatLevel = horde.threatLevel;
  let previousSupplies = loot.supplies;

  // Browser verlangen eine Nutzer-Geste, bevor Audio spielt.
  const unlockAudio = () => {
    void audioMixer.start();
    window.removeEventListener("keydown", unlockAudio);
    window.removeEventListener("pointerdown", unlockAudio);
  };
  window.addEventListener("keydown", unlockAudio);
  window.addEventListener("pointerdown", unlockAudio);

  mountHud(gameHudContainer);

  const source = createTelemetrySource();
  await source.start((sample) => {
    latestSample = sample;
    smoother.onSample(sample);
  });
  const saveCurrentSession = (): void => {
    void saveSession({
      ...sessionTracker.summarize(player.distanceM, loot.supplies),
      endedAt: new Date().toISOString(),
    });
  };
  window.addEventListener("beforeunload", () => {
    source.stop();
    saveCurrentSession(); // Best-effort - der Browser kann die Seite vor Abschluss beenden.
  });
  window.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "l") saveCurrentSession();
  });

  const clock = new FixedTimestepClock(60);
  let hudEmitAccumulator = 0;

  engine.runRenderLoop(() => {
    const now = performance.now() / 1000;
    const frameDt = engine.getDeltaTime() / 1000;

    clock.advance(now, (dt) => {
      const smoothedKmh = smoother.update(dt);
      player.update(dt, smoothedKmh);

      const hordeSpeedKmh = director.update(dt, smoothedKmh);
      const { caught } = horde.update(dt, smoothedKmh, hordeSpeedKmh);
      if (caught) {
        const suppliesLost = loot.onCaught();
        sessionTracker.noteCatch(suppliesLost);
        gameEvents.emit("player-caught", { gapM: horde.gapM });
      }
    });

    const currentThreatLevel = horde.threatLevel;
    loot.update(player.distanceM, currentThreatLevel);
    if (loot.supplies > previousSupplies) {
      audioMixer.playSupplyCollected();
      previousSupplies = loot.supplies;
    }
    sessionTracker.noteThreatLevel(currentThreatLevel);
    if (currentThreatLevel !== previousThreatLevel) {
      gameEvents.emit("threat-level-changed", { level: currentThreatLevel, previous: previousThreatLevel });
      audioMixer.setThreatLevel(currentThreatLevel);
      previousThreatLevel = currentThreatLevel;
    }

    // Die eine Zeile, die frueher zwei war - und die Annahme "die Kamera
    // laeuft entlang +Z" enthielt. Siehe render/world.ts.
    world.update(player.distanceM, frameDt);
    threatVisuals.update(frameDt, currentThreatLevel);
    audioMixer.updateHordePosition(player.distanceM, horde.gapM, horde.maxGapM);

    debugGraph.push(smoother.rawKmh, smoother.smoothedValueKmh);
    debugGraph.draw();

    scene.render();

    hudEmitAccumulator += frameDt;
    if (hudEmitAccumulator >= HUD_EMIT_INTERVAL_S) {
      hudEmitAccumulator = 0;
      gameEvents.emit("hud-state-changed", {
        speedKmh: smoother.smoothedValueKmh,
        distanceM: player.distanceM,
        threatLevel: currentThreatLevel,
        gapM: horde.gapM,
        supplies: loot.supplies,
      });
    }

    hud.textContent =
      `Quelle: ${source.name}\n` +
      `v roh/geglaettet: ${smoother.rawKmh.toFixed(1)} / ${smoother.smoothedValueKmh.toFixed(1)} km/h\n` +
      `Distanz (Spiel): ${player.distanceM.toFixed(1)} m\n` +
      `Strecke: ${world.name}` +
      (world.lapLengthM
        ? ` | Runde ${Math.floor(player.distanceM / world.lapLengthM) + 1}` +
          ` | ${(player.distanceM % world.lapLengthM).toFixed(0)}/${world.lapLengthM.toFixed(0)} m\n`
        : `\n`) +
      `Zustand: ${latestSample?.state ?? "-"}\n` +
      `Horde: ${currentThreatLevel} | gap=${horde.gapM.toFixed(1)}m | Phase=${director.currentPhase}\n` +
      `Supplies: ${loot.supplies} | [L] speichern, [B] Basis-Statistik\n` +
      `Audio: ${audioMixer.isStarted ? "an" : "wartet auf Klick/Taste"}\n` +
      `fps: ${engine.getFps().toFixed(0)}`;
  });
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
  const hud = document.getElementById("hud") as HTMLDivElement;
  const graphCanvas = document.getElementById("debugGraph") as HTMLCanvasElement;
  const gameHudContainer = document.getElementById("gameHud") as HTMLDivElement;

  // WebGPU wenn verfuegbar, sonst WebGL2 (docs/PLAN.md §2 Performance-Budget).
  const engine = (await EngineFactory.CreateAsync(canvas, {
    antialias: true,
    stencil: true,
  })) as Engine;

  const params = new URLSearchParams(window.location.search);
  if (params.get("scene") === "perf") {
    runPerfMode(engine, canvas, hud);
  } else {
    await runGameMode(engine, hud, graphCanvas, gameHudContainer);
  }

  window.addEventListener("resize", () => engine.resize());
}

bootstrap().catch((error) => {
  console.error("Bootstrap fehlgeschlagen:", error);
});
