<div align="center">

# 🧟 DEADRUN

**Ein Zombie-Runner, dessen Controller dein Laufband ist.**

First-Person-Lauf durch einen nächtlichen Park im Nebel. Hinter dir die Horde.
Dein Abstand zu ihr hängt an genau einer Zahl: der Bandgeschwindigkeit in km/h,
mehrmals pro Sekunde, direkt aus dem Bluetooth-Paket des PitPat DeeRun Walking Pad.

![Babylon.js 9](https://img.shields.io/badge/Babylon.js-9-BB464B?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square)
![Python](https://img.shields.io/badge/Python-%E2%89%A53.9-3776AB?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-76%20web%20%2B%205%20bridge-2EA44F?style=flat-square)
![Assets CC0](https://img.shields.io/badge/Assets-CC0-lightgrey?style=flat-square)

</div>

---

## Der Kern in einer Zeile

```
abstand(t) = abstand(t−1) + (v_spieler − v_horde) · dt
```

`v_spieler` kommt aus dem BLE-Paket. `v_horde` setzt der Director. Alles andere
ist Inszenierung.

*Zombies, Run!* schätzt die Distanz über GPS und Beschleunigungssensor und
verlangt „mindestens 10 % schneller". Hier liegt die exakte Bandgeschwindigkeit
vor. Der Chase ist präziser als das Original, und das ist der Grund, warum es
dieses Projekt gibt.

**Drei Leitregeln**

1. **Hands-free.** Beim Laufen tippt niemand. Dein Tempo *ist* der Controller.
2. **Lesbar aus 2 m.** Große Silhouetten, hoher Kontrast, Audio trägt die halbe Information.
3. **Nie gefährlich.** Das Band bewegt sich physisch. Siehe [Sicherheit](#sicherheit).

Kein Kampf. Von *Out 4 Blood* kommt ausschließlich die Optik: nasser Asphalt,
farbige Punktlichter im Nebel, kurze Sichtweite. Von *Zombies, Run!* kommt das
Spielprinzip: Chase-Intervalle, gesammelte Supplies, eine Basis, die zwischen
den Läufen wächst.

## Wie es zusammenhängt

```mermaid
flowchart LR
    pad["PitPat DeeRun<br/>Walking Pad"]
    bridge["deadrun-bridge<br/>Python · bleak"]
    ws["WebSocket<br/>:8765"]
    sim["Sim<br/>Pfeiltasten"]
    replay["Replay<br/>CSV-Mitschnitt"]
    tel["Telemetrie-Schicht<br/>Glättung · Clock"]
    director["Director<br/>v_horde · Bedrohungsstufe"]
    scene["Babylon.js 9<br/>Nebel · Lichter · Kulisse"]
    hud["React-HUD<br/>Abstand · Supplies"]
    save["IndexedDB<br/>Basis-Statistik"]

    pad -- "BLE Notify ~4 Hz" --> bridge --> ws --> tel
    sim --> tel
    replay --> tel
    tel --> director --> scene
    director --> hud
    director --> save
```

Drei Telemetriequellen hinter einer Schnittstelle, gewählt per URL-Parameter:

| Quelle | Aufruf | Wozu |
|---|---|---|
| **Sim** | `?source=sim` (Standard) | Pfeiltasten hoch/runter steuern km/h. Kein Bridge-Prozess, keine Hardware. |
| **Replay** | `?source=replay` | Spielt `web/public/recordings/sample_session.csv` ab, eine echte, umdecodierte Aufzeichnung. |
| **WebSocket** | `?source=websocket&url=ws://localhost:8765` | Verbindet sich mit der Bridge, mit oder ohne echtes Laufband. |

## Die Strecke ist echt

Die erste Strecke ist der **Kurpark Wiesbaden**: 1.090 m, geschlossener Rundweg,
31 Landmarken, gebaut aus OpenStreetMap über die Overpass-API. Das Werkzeug
unter `web/tools/route/` projiziert in eine lokale ENU-Ebene mit ganzzahligen
Zentimetern, vereinfacht mit Douglas-Peucker, trianguliert Flächen per Ear
Clipping und prüft die Datei mit **demselben Validator**, den das Spiel beim
Laden benutzt.

Was OSM nicht liefert, wird gestreut: Im Kurpark sind drei Bäume erfasst, im
Spiel stehen 700, flächengewichtet in die Parkwiesen verteilt. Laternen alle
24 m, abwechselnd links und rechts, mit emissiven Köpfen ohne Lichtbudget.
Jede Gattung eine Mesh mit Thin Instances: 700 Bäume und 43 Laternen kosten
vier Draw Calls.

Wie eine neue Strecke entsteht, steht in [`docs/geodata.md`](docs/geodata.md).

## Schnellstart

### Spiel, ohne Hardware

```bash
cd web
npm install
npm run dev        # http://127.0.0.1:5173  (Sim-Quelle, Pfeiltasten)
npm test           # vitest, 76 Tests
```

### Bridge, mit Laufband

```bash
cd bridge
python -m venv .venv && source .venv/bin/activate
pip install -e .
python -m deadrun_bridge --address <BLE-Adresse>
```

Die Bridge zeigt die Telemetrie live und schreibt sie nach
`recordings/session.csv`. Die BLE-Adresse des eigenen Geräts steht als
Vorgabe in der Bridge, wie man sie findet, steht in
[`docs/protocol.md`](docs/protocol.md).

### Beides zusammen

```bash
# Terminal 1
cd bridge
python -m deadrun_bridge.server --source sim    # oder --source ble

# Terminal 2
cd web && npm run dev
# dann im Browser: http://127.0.0.1:5173/?source=websocket&url=ws://localhost:8765
```

Tests der Bridge: `pytest bridge/tests/`

## Sicherheit

Die Bridge kann das Band **starten, stoppen und pausieren**. Jeder Befehl, der
das Band bewegt, verlangt `--confirm-motion`:

```bash
python -m deadrun_bridge --start 1.0 --confirm-motion   # Band läuft an!
python -m deadrun_bridge --stop
```

Sicherheitsclip einstecken. Niemand steht auf dem Band, wenn der Befehl abgeht.

## Das Protokoll

Reverse-engineered gegen das echte Gerät, 145 Pakete, Checksumme in 145 von
145 bestätigt. Vendor-Service, Telemetrie als 52-Byte-Notify mit etwa 4 Hz,
Steuerung per direktem Write ohne Heartbeat. Der Heartbeat aus dem
Referenzprojekt `azmke/pitpat-treadmill-control` funktioniert bei dieser
Firmware nicht, direkte Kommandos tun es.

Jedes Feld trägt in [`docs/protocol.md`](docs/protocol.md) einen Status:
*sicher*, *plausibel* oder *unbestätigt*, und den Beleg dazu. Geschwindigkeit,
Distanz, Kalorien, Laufzeit und Flags sind sicher. Schritte sind unbestätigt.
Steigung gibt es an diesem Gerät nicht.

## Stand

**Stand 2026-11-30.** Gebaut bis M5, mit einer echten Strecke. **Als Nächstes
M6**: Missionen, Audio-Drama, Web Bluetooth direkt. Die Lizenz des Codes ist
nicht festgelegt.

| Meilenstein | Was | Status |
|---|---|---|
| M0 | Vite + Babylon 9, Perf-Baseline auf Intel UHD 620 | ✅ gemessen, siehe [`docs/perf.md`](docs/perf.md) |
| M1 | Telemetrie-Schicht: Sim, Replay, WebSocket, Glättung, Debug-Graph | ✅ |
| M2 | Szene und Bewegung, Kamera an Telemetrie gekoppelt | ✅ |
| M3 | Optik: Nebel, 1 Schattenlicht, 3 farbige Punktlichter, Glow | ✅ erster Durchgang |
| M4 | Bedrohung: Director, Horde-Abstand, 4 Stufen, HUD | ✅ erster Durchgang |
| M5 | Fortschritt: Supplies, IndexedDB, Basis-Statistik; echte CC0-Assets | ✅ erster Durchgang, ohne Missionen |
| — | Echte Strecke aus OSM, Kulisse mit Bäumen und Laternen | ✅ Kurpark Wiesbaden |
| M6 | Ausbau: Missionen, Audio-Drama, Web Bluetooth direkt | ⏳ nicht begonnen |

Der Projektplan mit Budgets, Entscheidungen und dem, was ausdrücklich nicht
gebaut wird, steht in [`docs/PLAN.md`](docs/PLAN.md).

## Dokumentation

| Datei | Was drinsteht |
|---|---|
| [`docs/PLAN.md`](docs/PLAN.md) | Projektplan v2: Dreiklang, Budgets, Meilensteine, Entscheidungen |
| [`docs/protocol.md`](docs/protocol.md) | BLE-Protokoll des Laufbands, Feld für Feld mit Beleg |
| [`docs/geodata.md`](docs/geodata.md) | Strecken aus OpenStreetMap: Koordinaten, Werkzeug, Lizenzlage |
| [`docs/assets.md`](docs/assets.md) | Herkunft jedes Modells, jeder Textur, jedes Klangs |
| [`docs/perf.md`](docs/perf.md) | Leistungsmessungen auf der Zielhardware |

## Lizenzen

- **3D-Modelle, Texturen, Klänge:** CC0 von [Kenney](https://kenney.nl), je
  eine `License.txt` neben den Dateien. Details in [`docs/assets.md`](docs/assets.md).
- **Streckendaten:** OpenStreetMap, ODbL 1.0. Namensnennung reist im
  `attribution`-Block jeder Streckendatei mit, ein Test hält das fest.
  Offene Frage zur Share-alike-Pflicht in [`docs/geodata.md`](docs/geodata.md).
- **Code:** noch keine Lizenz festgelegt.
