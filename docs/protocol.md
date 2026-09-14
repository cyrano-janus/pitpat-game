# Protokoll-Reverse-Engineering — PitPat DeeRun

Stand: 2026-08-28. Alle Angaben live gegen das echte Gerät verifiziert (Notify-Analyse
von 145 echten Paketen inkl. einer ~60s-Laufphase bei 2,0 km/h, plus Start/Stop-Tests
über BLE-Write). Ergänzt Referenzwissen aus `azmke/pitpat-treadmill-control`
(MIT-lizenziert, Ziel-Hardware dort: PitPat T01/BA04).

## Geräteidentität

- BLE-Name: `PitPat-T01`
- BLE-Adresse: `C4:A9:B8:7A:F9:4D` (fix, siehe auch `run_pitpat_v2.py`/Bridge-Config)
- Es existiert eine zweite, sichtbare BLE-Identität `PitPat-World` auf einer
  benachbarten Adresse (`...F9:4C`) — vermutlich dieselbe Hardware mit einer zweiten
  GAP-Rolle oder ein Begleitgerät. Nicht weiter untersucht.

## GATT-Struktur

Live per `bleak` ausgelesen (rein lesende Discovery):

| Service | Characteristic | Eigenschaften | Rolle |
|---|---|---|---|
| `0000fba0-...` (vendor) | `0000fba2-...` | read, notify | **Telemetrie** (~4 Hz) |
| `0000fba0-...` (vendor) | `0000fba1-...` | read, write | **Steuerung** (Start/Stop/Speed) |
| `00001910-...` (vendor) | `00002b10-...` / `00002b11-...` | notify / write | unklarer Zweck, nicht verwendet |
| `00001801-...` (GATT Standard) | `00002a05-...` | indicate | Standard „Service Changed", irrelevant |

**Wichtig:** Das Referenz-Repo `azmke/pitpat-treadmill-control` nutzt für dasselbe
Gerätemodell `ff01`/`ff02` statt `fba1`/`fba2` und einen Heartbeat-Mechanismus
(`4d 00 <counter> ...`, nach jeder Notification zurückgeschrieben). Bei unserem
Gerät (andere Firmware-Revision) funktioniert dieser Heartbeat **nicht** — Pakete,
die darin eingebettet wurden, wurden komplett ignoriert (Zustand blieb `STOPPED`).
Stattdessen werden Kommandopakete **direkt** auf `fba1` geschrieben, ganz ohne
Heartbeat — das funktioniert zuverlässig.

## Telemetrie-Paket (Notify auf `fba2`)

Länge: **52 Byte**, fix. Header `68 34`. Byte 51 ist ein festes Endezeichen `43`.

**Checksumme (verifiziert, 145/145 echte Pakete korrekt):**

```
checksum = XOR(byte[1] .. byte[49])   # exklusiv byte 50
byte[50] == checksum
```

| Bytes | Feld | Typ | Status | Beleg |
|---|---|---|---|---|
| 0–1 | Header | fix `68 34` | sicher | — |
| 3–4 | `current_speed` | u16 BE, /1000 → km/h | **sicher** | live per BLE-Write-Test bestätigt (Zielwert kam exakt zurück) |
| 5–6 | `target_speed` | u16 BE, /1000 → km/h | **sicher** | dito |
| 7–10 | `distance` | u32 BE, **Meter, ganzzahlig** | **sicher** | Physik-Abgleich: 58s bei ⌀2,0 km/h → 32,2 m erwartet, Paket zeigt `32` |
| 10 | (Low-Byte v. Distanz) | — | — | war im alten `run_pitpat_v2.py` fälschlich als „Sekunden-Zähler" interpretiert |
| 11 | `current_incline` | u8 | **nicht anwendbar** | immer `0` — Gerät hat keinen Steigungsmotor |
| 12 | `target_incline` | u8, gedeckelt bei 192 | **nicht anwendbar** | immer `192` (Sentinel-Wert ohne Steigungsfunktion, keine echte Gradzahl) |
| 13 | `heart_rate` | u8 | **sicher, aber ungenutzt** | immer `0` — kein Pulsgurt gekoppelt |
| 14–17 | `steps` | u32 BE | **unbestätigt** | in unseren Aufzeichnungen durchgehend `0`, nie mit Bewegung korreliert getestet |
| 18–19 | `calories` | u16 BE, kcal | **sicher** | stieg ~1 Einheit / 25s während des Laufs — passt zur erwarteten Kalorienrate |
| 20–23 | `duration_ms` | u32 BE, Millisekunden seit Lauf-Start | **großteils sicher** | Bytes 22–23 stiegen exakt mit 1000/s; Bytes 20–21 blieben in unserer Session (60,7s) bei `0` — **Überlauf/Träger ins High-Word noch nicht getestet** (wäre nach 65,536s fällig) |
| 24 | `cycle_id` | u8 | plausibel | inkrementierte einmal beim Session-Wechsel |
| 25 | `firmware_version` | u8 | plausibel | Wert `31` in unseren Aufzeichnungen |
| 26 | `flags` | Bitfeld | **sicher** | siehe unten, live über Start/Stop-Test verifiziert |
| 27–28 | `max_speed` | u16 BE, /1000 → km/h | plausibel | konstant `12.0 km/h` |
| 29 | `max_incline` | u8 | plausibel | konstant `0` — bestätigt: kein Steigungsmotor |
| 30 | `device_type` (unteres 5-Bit) | u8 | unbestätigt | nicht weiter untersucht |
| 31 | Bracelet-Batterie-Indikator | u8 | plausibel (aus Referenz) | Wert `100` → „kein Armband" |
| 32–47 | `serial_number` | ASCII, 16 Byte | **sicher** | ergab lesbaren String `tPfz196BKFQqO367` |
| 48 | `ble_model` | u8 | plausibel (aus Referenz) | konstant `31` |
| 49 | `ble_brand` | u8 | plausibel (aus Referenz) | konstant `0` |
| 50 | Checksumme | u8 | **sicher** | s.o. |
| 51 | Ende-Byte | fix `43` | sicher | — |

### Flags-Byte (Byte 26) — Running State

```
state_bits = flags & 0b11000
  0b11000 (24) → STARTING   (Kommando angenommen, Motor noch nicht eingekuppelt)
  0b01000 ( 8) → RUNNING    (Motor läuft, current_speed == target_speed erreichbar)
  0b10000 (16) → PAUSED
  sonst   ( 0) → STOPPED
```

Zusätzlich (aus Referenz übernommen, bei uns nicht einzeln verifiziert):
Bit 0 = WLAN/„is_connected", Bits 1–2 = `binary`-Flag, Bit 7 = Einheit (0=metrisch/1=imperial).
Bei uns durchgehend metrisch, WLAN-Bit immer 0 (Gerät hat kein WLAN-Modul).

## Steuerkommandos (Write auf `fba1`)

23-Byte-Paket, **live verifiziert**: Start bei 1,0 km/h führte zuverlässig zu
`STOPPED → STARTING (~2s) → RUNNING`, Band lief sichtbar an. Stop führte sauber
zurück zu `STOPPED`.

```
Byte  0     : 0x6A                        (fix)
Byte  1     : 0x17                        (fix, Paketlänge-Code)
Byte  2–5   : 0x00 00 00 00               (fix)
Byte  6–7   : target_speed, u16 BE, ×1000 (z. B. 1000 = 1,0 km/h)
Byte  8     : ramp_seconds                (1 oder 5 — Bedeutung unklar, siehe unten)
Byte  9     : incline                     (0–255, bei uns wirkungslos getestet — kein Steigungsmotor)
Byte 10     : Nutzergewicht in kg          (Default 80)
Byte 11     : 0x00                        (fix)
Byte 12     : cmd_type                    (0=STOP, 2=PAUSE, 4=START/SET_SPEED; Bit 3 = mph statt kph)
Byte 13–20  : User-ID, u64 BE             (beliebiger Default aus Referenz übernommen, ohne erkennbare Wirkung)
Byte 21     : Checksumme = XOR(byte[1..20])
Byte 22     : 0x43                        (Ende-Byte, fix)
```

**Auto-Ramp bestätigt (2026-08-28, Testlauf 4,0 km/h/30s):** Ein Start-Kommando mit
`target_speed=4000` führt nicht zum Sprung auf 4,0 km/h, sondern das Gerät rampt
selbstständig über ~6 Sekunden von 1,0 auf 4,0 km/h hoch (unabhängig vom Byte-8-Wert
`ramp_seconds`, der bei diesem Test auf `1` stand). Stop rampt ebenso sanft ab statt
hart zu bremsen. Distanz akkumulierte während des Laufs plausibel weiter (30 m in
~27 s inkl. Rampe), Checksumme durchgehend gültig.

**Offene Punkte:**
- **Mindestgeschwindigkeit:** `target_speed` 300–500 (0,3–0,5 km/h) wurde vom Gerät
  angenommen (kein Fehler, Zustand ging auf `STARTING`), der Motor kuppelte aber nie
  ein. Bei `1000` (1,0 km/h) hat es zuverlässig funktioniert. Die genaue untere
  Grenze ist nicht bekannt — vermutlich irgendwo zwischen 0,5 und 1,0 km/h.
- **`ramp_seconds` (Byte 8):** Im Referenz-Repo wird `1` für Start/Stop/Pause und `5`
  für „Tempo während des Laufs ändern" verwendet (evtl. Beschleunigungsrampe in
  Sekunden). Bei uns nur mit `1` getestet.
- **Steigung (Byte 9):** Vermutlich wirkungslos, da Gerät ohne Steigungsmotor —
  nicht mit einem Wert ≠ 0 getestet, um unerwartetes Verhalten zu vermeiden.

## Sicherheitsrelevante Beobachtung

Der physische Sicherheitsclip an der Konsole **verhindert den BLE-Motorstart nicht**
— während unserer Tests war der Clip eingesteckt, das Gerät ist trotzdem nur über
das Kommando gestartet. Für `docs/safety.md` (§8 im Plan) bedeutet das: Softwareseitige
Sicherheitsmaßnahmen (Ramp-Limits, Verbindungsabbruch-Erkennung, Not-Stopp bei
BLE-Timeout) sind **die einzige Absicherung** — der Clip ersetzt sie nicht.

## Nächste offene Fragen für eine Folgesession

1. `steps` (Bytes 14–17) mit tatsächlicher Bewegung korrelieren — bislang nur `0` gesehen.
2. Verhalten von `duration_ms` (Bytes 20–23) über 65,536 Sekunden hinaus prüfen (Träger
   ins High-Word?).
3. Exakte untere Geschwindigkeitsgrenze für einen erfolgreichen Motorstart eingrenzen.
4. `device_type` (Byte 30) und die zwei unklaren Characteristics im Service `1910`
   (`2b10`/`2b11`) — evtl. irrelevant, aber nicht ausgeschlossen.
