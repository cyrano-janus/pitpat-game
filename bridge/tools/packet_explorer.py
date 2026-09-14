"""Live-Hex-Grid der 52 Telemetrie-Bytes. Veraendert sich ein Byte gegenueber
dem letzten Paket, wird es markiert - hilfreich, um noch unbekannte Felder
(Schritte, device_type, ...) einzugrenzen, waehrend man nebenher auf dem Band
laeuft und die Konsolenanzeige abliest.

Nutzung: python packet_explorer.py [--address MAC]
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from bleak import BleakClient  # noqa: E402

NOTIFY_CHAR_UUID = "0000fba2-0000-1000-8000-00805f9b34fb"
DEFAULT_ADDRESS = "C4:A9:B8:7A:F9:4D"

previous: bytearray | None = None


def render(raw: bytes) -> str:
    global previous
    cells = []
    for i, b in enumerate(raw):
        text = f"{b:02x}"
        if previous is not None and i < len(previous) and previous[i] != b:
            text = f"[{text}]"
        else:
            text = f" {text} "
        cells.append(text)
    previous = bytearray(raw)

    lines = []
    for row_start in range(0, len(raw), 8):
        row = cells[row_start : row_start + 8]
        lines.append(f"{row_start:3d}: " + " ".join(row))
    return "\n".join(lines)


def handler(_sender, data: bytearray) -> None:
    print(render(bytes(data)))
    print()


async def main() -> None:
    parser = argparse.ArgumentParser(description="Live-Hex-Grid fuer PitPat-Telemetrie")
    parser.add_argument("--address", default=DEFAULT_ADDRESS)
    args = parser.parse_args()

    async with BleakClient(args.address, timeout=20.0) as client:
        print(f"Verbunden mit {args.address}. Veraenderte Bytes stehen in [Klammern]. Strg+C beendet.\n")
        await client.start_notify(NOTIFY_CHAR_UUID, handler)
        try:
            while True:
                await asyncio.sleep(1.0)
        except KeyboardInterrupt:
            pass
        finally:
            await client.stop_notify(NOTIFY_CHAR_UUID)


if __name__ == "__main__":
    asyncio.run(main())
