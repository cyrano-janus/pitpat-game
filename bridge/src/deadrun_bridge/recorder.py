"""CSV-Mitschnitt einer Telemetrie-Session, mit den korrigierten Feldnamen
aus docs/protocol.md (loest die Distanz/Kalorien-Verwechslung aus dem alten
run_pitpat_v2.py ab)."""

from __future__ import annotations

import csv
from datetime import datetime
from typing import IO

from .protocol import TelemetrySample

COLUMNS = [
    "zeitpunkt",
    "running_state",
    "geschwindigkeit_kmh",
    "ziel_geschwindigkeit_kmh",
    "distanz_m",
    "kalorien_kcal",
    "laufzeit_ms",
    "herzfrequenz",
    "cycle_id",
    "checksum_valid",
    "rohbytes",
]


class SessionRecorder:
    def __init__(self, file: IO[str]):
        self._file = file
        self._writer = csv.writer(file)
        self._writer.writerow(COLUMNS)

    def write(self, sample: TelemetrySample) -> None:
        self._writer.writerow([
            datetime.now().isoformat(timespec="seconds"),
            sample.running_state.name,
            f"{sample.current_speed_kmh:.3f}",
            f"{sample.target_speed_kmh:.3f}",
            sample.distance_m,
            sample.calories_kcal,
            sample.duration_ms,
            sample.heart_rate,
            sample.cycle_id,
            sample.checksum_valid,
            sample.raw.hex(" "),
        ])
        self._file.flush()
