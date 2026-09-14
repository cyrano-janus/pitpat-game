import type { RunningState, SampleHandler, TelemetrySource } from "./types";

/** Wire-Format der Python-Bridge, siehe docs/PLAN.md §3. */
interface WireSample {
  t: number;
  speed_kmh: number;
  belt_seconds: number;
  distance_m: number;
  steps: number;
  calories: number;
  state: string;
  raw?: string;
}

const VALID_STATES: ReadonlySet<string> = new Set([
  "starting",
  "running",
  "paused",
  "stopped",
]);

function toRunningState(value: string): RunningState {
  return VALID_STATES.has(value) ? (value as RunningState) : "stopped";
}

/** Verbindet sich mit der Python-Bridge (bridge/src/deadrun_bridge/server.py). */
export class WebSocketSource implements TelemetrySource {
  readonly name = "websocket";
  private socket: WebSocket | null = null;

  constructor(private readonly url: string) {}

  start(onSample: SampleHandler): void {
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.addEventListener("message", (event) => {
      let wire: WireSample;
      try {
        wire = JSON.parse(event.data as string) as WireSample;
      } catch (error) {
        console.warn("Ungueltiges Telemetrie-Paket:", event.data, error);
        return;
      }
      onSample({
        t: performance.now() / 1000,
        speedKmh: wire.speed_kmh,
        beltSeconds: wire.belt_seconds,
        distanceM: wire.distance_m,
        steps: wire.steps,
        calories: wire.calories,
        state: toRunningState(wire.state),
      });
    });

    socket.addEventListener("error", (event) => {
      console.error("WebSocket-Fehler:", event);
    });
  }

  stop(): void {
    this.socket?.close();
    this.socket = null;
  }
}
