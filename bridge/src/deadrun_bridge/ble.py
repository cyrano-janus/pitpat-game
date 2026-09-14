"""BLE-Verbindung zum PitPat-DeeRun-Laufband.

Nutzt bleak. Telemetrie kommt per Notify auf `fba2`, Kommandos gehen per
direktem Write auf `fba1` raus - ohne Heartbeat-Mechanismus (anders als beim
ff01/ff02-Zweig aus azmke/pitpat-treadmill-control, der bei diesem Geraet
nicht funktioniert hat, siehe docs/protocol.md).
"""

from __future__ import annotations

import logging
from typing import Callable, Optional

from bleak import BleakClient

from .protocol import TelemetrySample, decode

logger = logging.getLogger(__name__)

NOTIFY_CHAR_UUID = "0000fba2-0000-1000-8000-00805f9b34fb"
WRITE_CHAR_UUID = "0000fba1-0000-1000-8000-00805f9b34fb"

OnSample = Callable[[TelemetrySample], None]


class TreadmillConnection:
    """Haelt die BLE-Verbindung zu genau einem Geraet."""

    def __init__(self, address: str, on_sample: Optional[OnSample] = None):
        self.address = address
        self.on_sample = on_sample
        self.client: Optional[BleakClient] = None
        self.latest: Optional[TelemetrySample] = None

    async def connect(self, timeout: float = 15.0) -> None:
        self.client = BleakClient(self.address, timeout=timeout)
        await self.client.connect()
        await self.client.start_notify(NOTIFY_CHAR_UUID, self._handle_notify)
        logger.info("Verbunden mit %s", self.address)

    async def disconnect(self) -> None:
        if self.client and self.client.is_connected:
            try:
                await self.client.stop_notify(NOTIFY_CHAR_UUID)
            except Exception:
                pass
            await self.client.disconnect()
            logger.info("Getrennt von %s", self.address)

    def _handle_notify(self, _sender, data: bytearray) -> None:
        sample = decode(bytes(data))
        if sample is None:
            logger.warning("Ungueltiges Paket: %s", bytes(data).hex(" "))
            return
        self.latest = sample
        if self.on_sample:
            self.on_sample(sample)

    async def send_command(self, packet: bytes) -> None:
        if not self.client or not self.client.is_connected:
            raise RuntimeError("Nicht verbunden")
        await self.client.write_gatt_char(WRITE_CHAR_UUID, packet, response=True)
        logger.info("Kommando gesendet: %s", packet.hex(" "))

    @property
    def is_connected(self) -> bool:
        return bool(self.client and self.client.is_connected)

    async def __aenter__(self) -> "TreadmillConnection":
        await self.connect()
        return self

    async def __aexit__(self, *exc_info) -> None:
        await self.disconnect()
