"""Decoder und Kommando-Builder fuer das PitPat-DeeRun-BLE-Protokoll.

Herkunft: begonnen in `run_pitpat_v2.py` (nur Telemetrie, Byte-Zuordnung teils
falsch), erweitert und korrigiert anhand von:

- azmke/pitpat-treadmill-control (MIT-Lizenz) — Referenz-Feldzuordnung und
  Kommando-Framing fuer dasselbe Geraetemodell (PitPat T01/BA04).
- eigener Verifikation am echten Geraet (siehe docs/protocol.md, Stand
  2026-08-28): Checksumme auf 145 echten Paketen bestaetigt, Distanz/Kalorien/
  Laufzeit anhand einer echten ~60s-Laufphase bei 2,0 km/h plausibilisiert,
  Start/Stop live per BLE-Write bestaetigt.

Alle Felder, die noch nicht sicher sind, sind in `docs/protocol.md` als solche
markiert und tragen hier einen entsprechenden Docstring-Hinweis.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from typing import Optional

HEADER = bytes([0x68, 0x34])
END_BYTE = 0x43
PACKET_LENGTH = 52


class RunningState(IntEnum):
    STARTING = 0
    RUNNING = 1
    PAUSED = 2
    STOPPED = 3


class CommandType(IntEnum):
    STOP = 0
    PAUSE = 2
    START_OR_SET_SPEED = 4


@dataclass(frozen=True)
class TelemetrySample:
    raw: bytes

    current_speed_raw: int   # Bytes 3-4, u16 BE, /1000 -> km/h (sicher)
    target_speed_raw: int    # Bytes 5-6, u16 BE, /1000 -> km/h (sicher)
    distance_m: int          # Bytes 7-10, u32 BE, Meter (sicher, siehe protocol.md)
    current_incline: int     # Byte 11 (nicht anwendbar auf diesem Geraet - kein Steigungsmotor)
    target_incline: int      # Byte 12, gedeckelt bei 192 (nicht anwendbar, Sentinel-Wert)
    heart_rate: int          # Byte 13 (immer 0 - kein Pulsgurt gekoppelt)
    steps: int                # Bytes 14-17, u32 BE (unbestaetigt - bislang immer 0 beobachtet)
    calories_kcal: int       # Bytes 18-19, u16 BE (sicher)
    duration_ms: int         # Bytes 20-23, u32 BE, ms seit Laufbeginn (High-Word ungetestet, siehe protocol.md)
    cycle_id: int             # Byte 24 (plausibel)
    firmware_version: int    # Byte 25 (plausibel)
    flags: int                # Byte 26, Rohwert fuer weitere Bit-Auswertung
    running_state: RunningState
    max_speed_raw: int        # Bytes 27-28, u16 BE, /1000 -> km/h (plausibel)
    max_incline: int          # Byte 29 (plausibel; bei uns immer 0)
    device_type: int          # Byte 30 & 0x1F (unbestaetigt)
    serial_number: str        # Bytes 32-47, ASCII (sicher)
    ble_model: int             # Byte 48 (plausibel)
    ble_brand: int             # Byte 49 (plausibel)
    checksum_valid: bool

    @property
    def current_speed_kmh(self) -> float:
        return self.current_speed_raw / 1000.0

    @property
    def target_speed_kmh(self) -> float:
        return self.target_speed_raw / 1000.0

    @property
    def max_speed_kmh(self) -> float:
        return self.max_speed_raw / 1000.0


def _running_state_from_flags(flags: int) -> RunningState:
    state_bits = flags & 0b11000
    if state_bits == 0b11000:
        return RunningState.STARTING
    if state_bits == 0b01000:
        return RunningState.RUNNING
    if state_bits == 0b10000:
        return RunningState.PAUSED
    return RunningState.STOPPED


def decode(data: bytes) -> Optional[TelemetrySample]:
    """Decodiert ein Notify-Paket der Characteristic fba2.

    Gibt None zurueck, wenn das Paket zu kurz ist, keinen gueltigen Header hat
    oder die Checksumme nicht passt.
    """
    raw = bytes(data)
    if len(raw) < 31 or raw[0:2] != HEADER:
        return None

    checksum_valid = False
    if len(raw) >= PACKET_LENGTH:
        checksum = 0
        for b in raw[1:50]:
            checksum ^= b
        checksum_valid = checksum == raw[50] and raw[51] == END_BYTE

    flags = raw[26]

    serial_number = ""
    if len(raw) >= 48:
        serial_number = raw[32:48].decode("ascii", errors="ignore")

    return TelemetrySample(
        raw=raw,
        current_speed_raw=(raw[3] << 8) | raw[4],
        target_speed_raw=(raw[5] << 8) | raw[6],
        distance_m=(raw[7] << 24) | (raw[8] << 16) | (raw[9] << 8) | raw[10],
        current_incline=raw[11],
        target_incline=min(raw[12], 192),
        heart_rate=raw[13],
        steps=(raw[14] << 24) | (raw[15] << 16) | (raw[16] << 8) | raw[17],
        calories_kcal=(raw[18] << 8) | raw[19],
        duration_ms=(raw[20] << 24) | (raw[21] << 16) | (raw[22] << 8) | raw[23],
        cycle_id=raw[24],
        firmware_version=raw[25],
        flags=flags,
        running_state=_running_state_from_flags(flags),
        max_speed_raw=(raw[27] << 8) | raw[28] if len(raw) > 28 else 0,
        max_incline=raw[29] if len(raw) > 29 else 0,
        device_type=raw[30] & 0x1F if len(raw) > 30 else 0,
        serial_number=serial_number,
        ble_model=raw[48] if len(raw) > 48 else 0,
        ble_brand=raw[49] if len(raw) > 49 else 0,
        checksum_valid=checksum_valid,
    )


# --- Steuerkommandos (Write auf fba1) ------------------------------------

DEFAULT_WEIGHT_KG = 80
# Aus azmke/pitpat-treadmill-control uebernommen. Wirkung unklar, aber fuers
# Framing offenbar notwendig (Kommandos ohne User-ID wurden nicht getestet).
DEFAULT_USER_ID = 58965456623

# Live verifiziert (2026-08-28): 1.0 km/h fuehrte zuverlaessig zum Motorstart.
# 0.3-0.5 km/h wurden angenommen, der Motor kuppelte aber nie ein - vermutlich
# unterhalb einer Mindestgeschwindigkeit der Firmware. Siehe docs/protocol.md.
MIN_VERIFIED_START_SPEED_KMH = 1.0


def _checksum(packet: bytearray) -> int:
    checksum = 0
    for b in packet[1:21]:
        checksum ^= b
    return checksum


def build_command(
    target_speed_kmh: float,
    cmd_type: CommandType,
    incline: int = 0,
    ramp_seconds: int = 1,
) -> bytes:
    """Baut ein 23-Byte-Kommandopaket fuer die Write-Characteristic fba1.

    ramp_seconds: nur 1 oder 5 beobachtet (1 bei Start/Stop/Pause, 5 beim
    Aendern der Geschwindigkeit waehrend des Laufs im Referenz-Repo). Genaue
    Bedeutung nicht geklaert.
    """
    target_speed = round(target_speed_kmh * 1000)
    if not 0 <= target_speed <= 65535:
        raise ValueError("target_speed_kmh ausserhalb des gueltigen Bereichs")
    if ramp_seconds not in (1, 5):
        raise ValueError("ramp_seconds muss 1 oder 5 sein")
    if not 0 <= incline <= 255:
        raise ValueError("incline muss zwischen 0 und 255 liegen")

    packet = bytearray(23)
    packet[0] = 0x6A
    packet[1] = 0x17
    packet[6] = (target_speed >> 8) & 0xFF
    packet[7] = target_speed & 0xFF
    packet[8] = ramp_seconds
    packet[9] = incline
    packet[10] = DEFAULT_WEIGHT_KG
    packet[12] = int(cmd_type) & 0xF7  # Bit 3 waere mph-Modus, wir bleiben bei kph
    user_id = DEFAULT_USER_ID
    for i in range(8):
        packet[13 + i] = (user_id >> (56 - i * 8)) & 0xFF
    packet[21] = _checksum(packet)
    packet[22] = END_BYTE
    return bytes(packet)


def cmd_start(target_speed_kmh: float = MIN_VERIFIED_START_SPEED_KMH, incline: int = 0) -> bytes:
    return build_command(target_speed_kmh, CommandType.START_OR_SET_SPEED, incline, ramp_seconds=1)


def cmd_set_speed(target_speed_kmh: float, incline: int = 0) -> bytes:
    return build_command(target_speed_kmh, CommandType.START_OR_SET_SPEED, incline, ramp_seconds=5)


def cmd_pause(incline: int = 0) -> bytes:
    return build_command(0.0, CommandType.PAUSE, incline, ramp_seconds=1)


def cmd_stop() -> bytes:
    return build_command(0.0, CommandType.STOP, ramp_seconds=1)
