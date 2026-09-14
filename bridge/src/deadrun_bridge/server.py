"""WebSocket-Server: broadcastet Telemetrie-Samples als JSON-Zeilen (siehe
docs/PLAN.md §3) an beliebig viele verbundene Clients (das Web-Spiel).

Reine Telemetrie-Weiterleitung - kein Kommando-Kanal in diese Richtung (M1).
Laufband-Steuerung aus dem Spiel heraus ist erst fuer M6 vorgesehen, siehe
docs/PLAN.md §8.

Nutzung:
    python -m deadrun_bridge.server --source ble --address C4:A9:B8:7A:F9:4D
    python -m deadrun_bridge.server --source sim
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import time

import websockets

from .ble import TreadmillConnection
from .protocol import TelemetrySample
from .sim import SimulatedSource

logger = logging.getLogger(__name__)

DEFAULT_ADDRESS = "C4:A9:B8:7A:F9:4D"
DEFAULT_PORT = 8765


def sample_to_wire(sample: TelemetrySample) -> dict:
    """Wandelt ein TelemetrySample ins Wire-Format aus docs/PLAN.md §3 um."""
    return {
        "t": time.time(),
        "speed_kmh": round(sample.current_speed_kmh, 3),
        "belt_seconds": round(sample.duration_ms / 1000, 3),
        "distance_m": sample.distance_m,
        "steps": sample.steps,
        "calories": sample.calories_kcal,
        "state": sample.running_state.name.lower(),
        "raw": sample.raw.hex() if sample.raw else "",
    }


class Broadcaster:
    """Haelt die verbundenen WebSocket-Clients und verteilt Nachrichten."""

    def __init__(self) -> None:
        self.clients: set = set()

    async def register(self, ws) -> None:
        self.clients.add(ws)
        logger.info("Client verbunden (%d gesamt)", len(self.clients))

    async def unregister(self, ws) -> None:
        self.clients.discard(ws)
        logger.info("Client getrennt (%d gesamt)", len(self.clients))

    async def broadcast(self, message: str) -> None:
        if not self.clients:
            return
        await asyncio.gather(
            *(client.send(message) for client in list(self.clients)),
            return_exceptions=True,
        )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="DEADRUN Telemetrie-Bridge (WebSocket-Server)")
    parser.add_argument("--source", choices=["ble", "sim"], default="sim")
    parser.add_argument("--address", default=DEFAULT_ADDRESS, help="BLE-Adresse (nur --source ble)")
    parser.add_argument("--sim-speed", type=float, default=5.0, help="km/h (nur --source sim)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--host", default="0.0.0.0")
    return parser.parse_args()


async def run_server(args: argparse.Namespace) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    broadcaster = Broadcaster()
    loop = asyncio.get_running_loop()

    def on_sample(sample: TelemetrySample) -> None:
        message = json.dumps(sample_to_wire(sample))
        loop.create_task(broadcaster.broadcast(message))

    async def handler(ws) -> None:
        await broadcaster.register(ws)
        try:
            async for _message in ws:
                pass  # kein Kommando-Kanal in M1 - Clients senden nichts Sinnvolles
        finally:
            await broadcaster.unregister(ws)

    server = await websockets.serve(handler, args.host, args.port)
    logger.info("WebSocket-Server auf %s:%d (Quelle: %s)", args.host, args.port, args.source)

    try:
        if args.source == "ble":
            conn = TreadmillConnection(args.address, on_sample=on_sample)
            await conn.connect()
            try:
                await asyncio.Future()
            finally:
                await conn.disconnect()
        else:
            sim = SimulatedSource(on_sample, speed_kmh=args.sim_speed)
            await sim.run()
    finally:
        server.close()
        await server.wait_closed()


def run() -> None:
    args = parse_args()
    try:
        asyncio.run(run_server(args))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    run()
