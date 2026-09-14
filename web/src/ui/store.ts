import { useSyncExternalStore } from "react";
import { gameEvents, type HudState } from "../core/events";

/**
 * Bruecke zwischen dem EventBus (core/events.ts) und React. React rendert
 * NICHT jeden Frame neu - nur wenn `hud-state-changed` tatsaechlich feuert
 * (siehe main.ts, wo das nur bei sichtbaren Aenderungen passiert).
 */
let state: HudState = { speedKmh: 0, distanceM: 0, threatLevel: "ruhe", gapM: 50, supplies: 0 };
const listeners = new Set<() => void>();

gameEvents.on("hud-state-changed", (next) => {
  state = next;
  listeners.forEach((listener) => listener());
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): HudState {
  return state;
}

export function useHudState(): HudState {
  return useSyncExternalStore(subscribe, getSnapshot);
}
