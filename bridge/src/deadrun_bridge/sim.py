"""Synthetische Telemetrie fuer Tests ohne Hardware (Bridge-Seite).

Fuer die eigentliche Tastatursteuerung beim Entwickeln gibt es bereits
`web/src/telemetry/sim.ts` (laeuft komplett im Browser, ganz ohne Bridge).
Dieses Modul hier ist fuer den Fall gedacht, dass man den WebSocket-Pfad
selbst testen will, ohne am Laufband zu stehen.
"""

from __future__ import annotations

import asyncio
import time

from .protocol import RunningState, TelemetrySample


class SimulatedSource:
    """Erzeugt periodisch TelemetrySample-Objekte mit konstantem Tempo."""

    def __init__(self, on_sample, speed_kmh: float = 5.0, hz: float = 4.0):
        self.on_sample = on_sample
        self.speed_kmh = speed_kmh
        self.hz = hz
        self._distance_m = 0.0
        self._start = time.monotonic()
        self._running = True

    async def run(self) -> None:
        while self._running:
            elapsed = time.monotonic() - self._start
            self._distance_m += (self.speed_kmh / 3.6) * (1 / self.hz)

            speed_raw = round(self.speed_kmh * 1000)
            sample = TelemetrySample(
                raw=b"",
                current_speed_raw=speed_raw,
                target_speed_raw=speed_raw,
                distance_m=int(self._distance_m),
                current_incline=0,
                target_incline=0,
                heart_rate=0,
                steps=0,
                calories_kcal=0,
                duration_ms=int(elapsed * 1000),
                cycle_id=1,
                firmware_version=0,
                flags=0,
                running_state=RunningState.RUNNING if self.speed_kmh > 0 else RunningState.STOPPED,
                max_speed_raw=12000,
                max_incline=0,
                device_type=0,
                serial_number="SIM",
                ble_model=0,
                ble_brand=0,
                checksum_valid=True,
            )
            self.on_sample(sample)
            await asyncio.sleep(1 / self.hz)

    def stop(self) -> None:
        self._running = False
