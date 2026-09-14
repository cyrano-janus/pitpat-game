import type { ThreatLevel } from "./threat";

/**
 * Kleiner getypter Pub/Sub-Bus. Verbindet Babylon-Szene, Director/GameState
 * und das React-HUD, ohne dass eine der Seiten die andere direkt kennt.
 *
 * React soll NICHT jeden Frame neu rendern - nur wenn sich ein fuer das HUD
 * relevanter Wert tatsaechlich aendert (z. B. per useSyncExternalStore auf
 * ein bestimmtes Event). Die Babylon-Szene selbst laeuft komplett ausserhalb
 * von React.
 */
export type Listener<T> = (payload: T) => void;
export type Unsubscribe = () => void;

export class EventBus<TEvents extends Record<string, unknown>> {
  private listeners: { [K in keyof TEvents]?: Set<Listener<TEvents[K]>> } = {};

  on<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): Unsubscribe {
    let set = this.listeners[event];
    if (!set) {
      set = new Set();
      this.listeners[event] = set;
    }
    set.add(listener);
    return () => set!.delete(listener);
  }

  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    this.listeners[event]?.forEach((listener) => listener(payload));
  }
}

export interface HudState {
  speedKmh: number;
  distanceM: number;
  threatLevel: ThreatLevel;
  gapM: number;
  supplies: number;
}

export interface GameEvents extends Record<string, unknown> {
  "perf-sample": { fps: number; drawCalls: number };
  "hud-state-changed": HudState;
  "threat-level-changed": { level: ThreatLevel; previous: ThreatLevel };
  "player-caught": { gapM: number };
}

export const gameEvents = new EventBus<GameEvents>();
