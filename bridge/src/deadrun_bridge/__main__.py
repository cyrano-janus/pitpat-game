"""CLI: verbindet sich mit dem DeeRun, zeigt Telemetrie live an und schreibt
sie in eine CSV-Datei. Optional: einzelne Steuerkommandos zum Testen.

Beispiele:
    python -m deadrun_bridge --address C4:A9:B8:7A:F9:4D
    python -m deadrun_bridge --start 1.0 --confirm-motion
    python -m deadrun_bridge --stop
"""

from __future__ import annotations

import argparse
import asyncio
import signal
from pathlib import Path

from . import protocol
from .ble import TreadmillConnection
from .recorder import SessionRecorder

DEFAULT_ADDRESS = "C4:A9:B8:7A:F9:4D"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="DEADRUN Bridge CLI")
    parser.add_argument("--address", default=DEFAULT_ADDRESS, help="BLE-Adresse des Laufbands")
    parser.add_argument("--out", default="recordings/session.csv", help="Ziel-CSV fuer den Mitschnitt")
    parser.add_argument("--start", type=float, metavar="KMH", help="Startet das Band mit der angegebenen Geschwindigkeit")
    parser.add_argument("--stop", action="store_true", help="Sendet ein Stop-Kommando")
    parser.add_argument("--pause", action="store_true", help="Sendet ein Pause-Kommando")
    parser.add_argument(
        "--confirm-motion",
        action="store_true",
        help="Erforderlich fuer --start: bestaetigt, dass niemand gefaehrdet wird, wenn sich das Band bewegt",
    )
    return parser.parse_args()


async def run_async(args: argparse.Namespace) -> None:
    if args.start is not None and not args.confirm_motion:
        raise SystemExit(
            "--start bewegt das Band physisch. Bitte zusaetzlich --confirm-motion angeben, "
            "nachdem sichergestellt ist, dass niemand gefaehrdet wird."
        )

    stop_event = asyncio.Event()

    def handle_signal(*_args):
        stop_event.set()

    loop = asyncio.get_event_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, handle_signal)

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with out_path.open("w", newline="", encoding="utf-8") as csv_file:
        recorder = SessionRecorder(csv_file)
        count = 0

        def on_sample(sample):
            nonlocal count
            count += 1
            recorder.write(sample)
            print(
                f"{count:04d} | {sample.running_state.name:8s} | "
                f"v={sample.current_speed_kmh:.1f}/{sample.target_speed_kmh:.1f} km/h | "
                f"dist={sample.distance_m} m | kcal={sample.calories_kcal} | "
                f"t={sample.duration_ms/1000:.1f}s | checksum={'ok' if sample.checksum_valid else 'FEHLER'}"
            )

        conn = TreadmillConnection(args.address, on_sample=on_sample)
        print(f"Verbinde mit {args.address} ...")
        await conn.connect()
        print("Verbunden. Strg+C beendet.")

        try:
            if args.stop:
                await conn.send_command(protocol.cmd_stop())
            elif args.pause:
                await conn.send_command(protocol.cmd_pause())
            elif args.start is not None:
                await conn.send_command(protocol.cmd_start(args.start))

            await stop_event.wait()
        finally:
            await conn.disconnect()
            print(f"Aufzeichnung gespeichert: {out_path}")


def run() -> None:
    args = parse_args()
    asyncio.run(run_async(args))


if __name__ == "__main__":
    run()
