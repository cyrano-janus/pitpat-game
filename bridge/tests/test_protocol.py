"""Decoder-Tests gegen echte, am Geraet aufgezeichnete Pakete.

Die Rohpakete stammen aus einer echten Session (siehe docs/protocol.md,
Stand 2026-08-28): eine Ruhephase, gefolgt von einer ~60s-Laufphase bei
konstant 2,0 km/h.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from deadrun_bridge.protocol import RunningState, decode  # noqa: E402


def _pkt(hexstr: str) -> bytes:
    return bytes.fromhex(hexstr.replace(" ", ""))


# Ruhephase, Band steht still (Distanz 31 m ist ein Ueberbleibsel des vorherigen
# Cycles - cycle_id 0x73 statt 0x74 wie in den anderen Fixtures, siehe docs/protocol.md).
STOPPED_PACKET = _pkt(
    "68 34 00 00 00 00 00 00 00 00 1f 00 c0 00 00 00 00 00 00 00 00 00 00 00 "
    "73 1f 00 2e e0 00 06 64 74 50 66 7a 31 39 36 42 4b 46 51 71 4f 33 36 37 "
    "1f 00 20 43"
)

# Allererstes Paket der Laufphase: 1,0 km/h, gerade erst gestartet
# (Distanz/Kalorien/Laufzeit noch bei 0).
RUNNING_PACKET = _pkt(
    "68 34 00 03 e8 03 e8 00 00 00 00 00 c0 00 00 00 00 00 00 00 00 00 00 00 "
    "74 1f 08 2e e0 00 06 64 74 50 66 7a 31 39 36 42 4b 46 51 71 4f 33 36 37 "
    "1f 00 30 43"
)

# Spaeter in der Laufphase: 2,0 km/h, 20 m zurueckgelegt, 38s Laufzeit, 1 kcal.
RUNNING_PACKET_LATER = _pkt(
    "68 34 00 07 d0 07 d0 00 00 00 14 00 c0 00 00 00 00 00 00 01 00 00 94 70 "
    "74 1f 08 2e e0 00 06 64 74 50 66 7a 31 39 36 42 4b 46 51 71 4f 33 36 37 "
    "1f 00 c1 43"
)


def test_stopped_packet():
    sample = decode(STOPPED_PACKET)
    assert sample is not None
    assert sample.checksum_valid
    assert sample.running_state == RunningState.STOPPED
    assert sample.current_speed_kmh == 0.0
    assert sample.target_speed_kmh == 0.0
    assert sample.cycle_id == 0x73


def test_running_packet():
    sample = decode(RUNNING_PACKET)
    assert sample is not None
    assert sample.checksum_valid
    assert sample.running_state == RunningState.RUNNING
    assert sample.current_speed_kmh == 1.0
    assert sample.target_speed_kmh == 1.0
    assert sample.distance_m == 0
    assert sample.calories_kcal == 0
    assert sample.duration_ms == 0
    assert sample.serial_number == "tPfz196BKFQqO367"


def test_running_packet_later_in_session():
    sample = decode(RUNNING_PACKET_LATER)
    assert sample is not None
    assert sample.checksum_valid
    assert sample.running_state == RunningState.RUNNING
    assert sample.current_speed_kmh == 2.0
    assert sample.distance_m == 20
    assert sample.calories_kcal == 1
    assert sample.duration_ms == 38000


def test_invalid_header_returns_none():
    garbage = bytes([0x00] * 52)
    assert decode(garbage) is None


def test_too_short_returns_none():
    assert decode(bytes([0x68, 0x34])) is None
