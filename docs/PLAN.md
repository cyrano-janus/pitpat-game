# DEADRUN — Projektplan v2

Zombie-Runner für das PitPat DeeRun Walking Pad
Web-Game · Babylon.js 9 · First-Person · Optik nach *Out 4 Blood* · Spielprinzip nach *Zombies, Run!*

Plan vom 27.08.2026 · ersetzt Plan v1 (Python/pygame) · der erreichte Stand steht im [README](../README.md) unter „Stand"

**Getroffene Entscheidungen**

| | |
|---|---|
| Engine | Babylon.js 9.x, code-first mit Vite + TypeScript (kein Editor) |
| Kampf | **keiner.** Von *Out 4 Blood* kommt ausschließlich die Optik |
| Telemetrie | Python-Bridge über WebSocket **und** Web Bluetooth, hinter einer gemeinsamen Schnittstelle |
| Umfang | Solo, kein Netcode, kein Server |

---

## 1. Der Dreiklang

Drei Dinge treffen aufeinander, und jedes bringt genau eine Sache mit:

- **Zombies, Run!** liefert das Spielprinzip: Audio-Drama trägt die Geschichte, Chase-Intervalle
  treiben das Tempo, gesammelte Supplies lassen zwischen den Läufen eine Basis wachsen.
- **Out 4 Blood** liefert die Bildsprache: nasser Asphalt, harte farbige Punktlichter im Nebel,
  dunkle Gassen, hoher Kontrast, greifbare Bedrohung.
- **Dein Laufband** liefert die Wahrheit. Zombies, Run! *schätzt* Distanz über GPS und
  Beschleunigungssensor und verlangt „mindestens 10 % schneller". Du hast die exakte
  Bandgeschwindigkeit in km/h, mehrmals pro Sekunde. Dein Chase ist präziser als das Original —
  und das ist der eigentliche Grund, warum dieses Projekt Sinn hat.

Der Kern in einer Zeile:

```
abstand(t) = abstand(t−1) + (v_spieler − v_horde) · dt
```

`v_spieler` kommt aus dem BLE-Paket. `v_horde` setzt der Director. Alles andere ist Inszenierung.

**Die drei Leitregeln bleiben aus v1 unverändert gültig:**

1. **Hands-free.** Beim Laufen tippt niemand. Dein Tempo *ist* der Controller.
2. **Lesbar aus 2 m.** Große Silhouetten, hoher Kontrast, und Audio trägt die halbe Information.
3. **Nie gefährlich.** Siehe §8.

---

## 2. Was wir von *Out 4 Blood* übernehmen — und was ausdrücklich nicht

Der Entwickler nennt selbst „high geometry and point lights with shadows", rund **500 MB
Preload**, und dass es auf einem Surface Pro 7 einbricht. Deine Intel UHD 620 liegt in
derselben Leistungsklasse. Der Look ist erreichbar, das Budget dahinter nicht. Also trennen
wir sauber:

**Übernehmen**

- Dunkle, nächtliche Straßenzüge mit nasser, spiegelnder Fahrbahn
- Wenige, aber kräftige **farbige Punkt- und Spotlichter** — Notbeleuchtung, brennende
  Tonnen, Neonreste, Autoscheinwerfer
- Dichter Nebel mit Lichtstreuung; Sichtweite bewusst kurz
- PBR-Materialien, aber mit gedrosseltem Detailgrad
- Post-Processing: Bloom, Vignette, Filmkorn, dezente chromatische Aberration, Color-Grading
- Sounddesign als tragende Säule, nicht als Deko
- React-Overlay für UI/HUD über dem Canvas (genau wie dort gelöst)

**Nicht übernehmen**

- 500 MB Preload → unser Budget: **unter 60 MB** für den ersten Content-Stand
- Viele schattenwerfende Punktlichter → **ein** schattenwerfendes Licht in Echtzeit,
  der Rest gebacken oder schattenlos
- Große Mengen skelettanimierter Zombies gleichzeitig → §4, „Die Horde ist ein Klang"
- Havok/Physik → brauchen wir ohne Kampf praktisch nicht; spart Ladezeit und Komplexität
- Waffen, Wellen, Co-op, Netcode

### Performance-Budget (verbindlich, nicht Wunschliste)

| Größe | Ziel |
|---|---|
| Auflösung / Framerate | 1600×900 bei stabilen 60 fps, Fallback 1280×720 |
| Renderer | WebGPU wenn verfügbar, sonst WebGL2 |
| Draw Calls | < 150 pro Frame |
| Dreiecke sichtbar | < 400.000 |
| Echtzeit-Schatten | 1 Lichtquelle, 1024er Map, Blur Exponential |
| Skinned Meshes gleichzeitig | ≤ 8 |
| Texturen | KTX2/Basis komprimiert, max. 1024² für Props |
| Meshes | glTF mit meshopt/Draco, Thin Instances für alles Wiederkehrende |
| Gesamt-Download | < 60 MB, progressiv nachladend |

Der wichtigste Satz des ganzen Dokuments: **die Perf-Baseline kommt vor der Kunst.**
In M2 messen wir auf deinem T490, was das Gerät bei diesem Szenenaufbau wirklich schafft.
Erst diese Zahl entscheidet, wie viel Optik in M3 möglich ist — nicht umgekehrt.

### Konkrete Babylon-Bausteine für den Look

`DefaultRenderingPipeline` (Bloom, FXAA, Korn, Vignette, chromatische Aberration) ·
`ImageProcessingConfiguration` mit `colorGradingTexture` für die LUT ·
`GlowLayer` für Neon und glühende Augen · exponentieller Szenennebel (`FOGMODE_EXP2`) ·
`VolumetricLightScatteringPostProcess` sparsam für einzelne Godrays ·
kleine `.env`-IBL-Datei für Grundstimmung · `ReflectionProbe` nur wenn nasser Asphalt
es wirklich braucht, sonst gefakte Screen-Space-Spiegelung über eine Detail-Textur.

**Asset-Strategie:** Kitbashing aus CC0-Quellen (Quaternius, Kenney, Poly Haven), stilistische
Einheit kommt aus Beleuchtung und Grading, nicht aus der Herkunft der Meshes. Für ein
Ein-Personen-Projekt ist das der einzige Weg zu visueller Konsistenz.

---

## 3. Architektur

Der zentrale Schnitt bleibt derselbe wie in v1 — er ist jetzt nur sprachübergreifend:
**die Telemetrie-Quelle ist austauschbar, und das Spiel weiß nicht, woher die Daten kommen.**

```
   Laufband (BLE)
        │
   ┌────┴──────────────────────┐
   │                           │
┌──▼───────────────┐   ┌───────▼──────────────┐
│ bridge/ (Python) │   │ Web Bluetooth        │
│ bleak + Decoder  │   │ direkt im Browser    │
│ WebSocket :8765  │   │ (navigator.bluetooth)│
│ + CSV-Recorder   │   │                      │
└──────┬───────────┘   └───────┬──────────────┘
       │                       │
       └───────────┬───────────┴──── SimSource (Tastatur/Profil)
                   │            └──── ReplaySource (CSV)
                   ▼
        ┌──────────────────────────┐
        │ TelemetrySource          │  gemeinsame Schnittstelle
        │  → TelemetrySample       │
        └──────────┬───────────────┘
                   ▼
             Smoothing / Interpolation      ← BLE 1–4 Hz, Spiel 60 Hz
                   ▼
        ┌──────────────────────────┐
        │ GameState (60 Hz)        │
        │  Director → Horde        │
        │  Session  → Distanz/Loot │
        └──────┬────────────┬──────┘
               ▼            ▼
      Babylon.js Scene   React HUD
      + Web Audio        (Overlay)
```

**Warum vier Quellen und nicht eine:** Du kannst das komplette Spiel am Schreibtisch
entwickeln. `SimSource` (Tastatur: hoch/runter regelt km/h) und `ReplaySource` (spielt eine
echte aufgezeichnete Session ab) bedeuten, dass du nur zum Verifizieren aufs Band steigen
musst. Ohne diesen Schnitt kostet jeder Test 20 Minuten Laufen, und daran stirbt so ein
Projekt.

**Warum beide Hardware-Wege:** Die Python-Bridge ist der Standard — dein Decoder existiert
schon, Reconnect-Logik ist dort einfacher, und sie schneidet jede Session als CSV mit
(Voraussetzung für `ReplaySource` und für weiteres Protokoll-Reverse-Engineering).
Web Bluetooth ist der bequeme Weg für „ich will einfach nur laufen": ein Prozess, ein
Browserfenster. Beide liefern denselben `TelemetrySample`, also ist die Wahl eine
Einstellung und keine Architekturfrage.

### Bridge-Protokoll

Die Bridge sendet über WebSocket JSON-Zeilen, etwa 4× pro Sekunde:

```json
{
  "t": 1756291200.412,
  "speed_kmh": 5.2,
  "belt_seconds": 743.5,
  "distance_m": 1032.0,
  "steps": 1418,
  "calories": 61,
  "state": "running",
  "raw": "6834..."
}
```

`raw` bleibt drin, solange das Protokoll nicht vollständig geklärt ist — so kann das Spiel
später Felder nutzen, die die Bridge heute noch nicht versteht.

### Das unterschätzte Problem: 4 Hz gegen 60 fps

BLE liefert unregelmäßig, das Spiel rendert 60 Bilder pro Sekunde. Dazwischen gehört eine
Glättung: exponentielles Filter plus Interpolation zwischen Samples, plus eine Totzone gegen
Zittern bei konstantem Tempo. Die Kunst ist die Balance — die Kamera darf nicht ruckeln, aber
wenn du wirklich lossprintest, muss das in unter einer Sekunde im Bild ankommen.
**Diese Kurve richtig hinzubekommen entscheidet mehr über das Spielgefühl als jeder Shader.**

---

## 4. Gameplay ohne Kampf

Ohne Waffen muss die Bedrohung vollständig aus Inszenierung kommen. Das ist machbar — genau
so funktioniert Zombies, Run! seit über einem Jahrzehnt — verlangt aber Disziplin an vier
Stellen:

**Die Horde ist ein Klang, kein Mesh.** Der Hauptteil der Bedrohung entsteht über
positionalen Sound hinter dir: Schritte, Keuchen, Kreischen, näher werdend. Sichtbar werden
einzelne Silhouetten nur in den letzten Metern vor dem Fail-State, und dann reichen wenige
animierte Modelle. Das löst gleichzeitig das Performance-Problem und ist dramatisch stärker
als eine sichtbare Menge.

**Bedrohung in vier Stufen**, jede mit klaren Signalen:

| Stufe | Audio | Bild |
|---|---|---|
| Ruhe | Ambient, Funkstimme, Musik | normale Sättigung, weiter Nebel |
| Gewittert | erstes Kreischen hinten | Sättigung sinkt, Vignette zieht an |
| Verfolgung | Schritte deutlich, Musik-Layer setzt ein | Rand rötlich, Kamera atmet, FOV leicht auf |
| Griffweite | Sound bricht auf, Herzschlag | starke Vignette, Bildstörung, kurze Blicke zurück |

**Fail-State ist Verlust, nicht Tod.** Wenn die Horde dich einholt, verlierst du Supplies —
kein Game Over, kein Neustart. Das ist der klügste Griff des Originals: Das Spiel darf dich
antreiben, aber es darf einen 40-Minuten-Lauf niemals wertlos machen.

**Steuerung über Tempo-Schwellen.** Alles, was du im Spiel entscheidest, entscheidest du mit
den Beinen: schneller als X für Y Sekunden nimmt die linke Gasse, langsamer als Z lässt dich
verstecken statt rennen. Optional ein kleiner Bluetooth-Presenter am Griff für „Bestätigen" —
aber das Spiel muss vollständig ohne spielbar bleiben.

**Der Retention-Motor liegt zwischen den Läufen.** Supplies sammelst du automatisch beim
Laufen; ausgegeben werden sie danach am Schreibtisch, in einer wachsenden Basis, die neue
Missionen und Fähigkeiten freischaltet. Der Grund, morgen wieder aufs Band zu steigen,
entsteht nicht während des Laufens, sondern danach.

**Missionsstruktur:** 30–40 Minuten, erzählerisch gerahmt. Funkstimme gibt ein Ziel, unterwegs
eskaliert etwas, am Ende ein Safehouse. Als YAML-Skript, damit Content ohne Codeänderung
entsteht. Dazu ein freier Modus ohne Story für kurze Läufe.

**Audio:** Web Audio API mit geschichteter Musik nach Bedrohungsstufe, Ducking unter der
Sprecherstimme, `PannerNode` für die Horde. Deine eigene Musik lässt sich über die File
System Access API einbinden — der Browser darf einen Ordner lesen, wenn du ihn einmal
auswählst.

---

## 5. Repo-Struktur

```
pitpat-game/
├── README.md
├── docs/
│   ├── PLAN.md                     # dieses Dokument
│   ├── protocol.md                 # BLE-Reverse-Engineering, wachsend
│   ├── artstyle.md                 # Referenzen, Palette, Lichtregeln
│   ├── perf.md                     # Messwerte T490, Budget-Historie
│   └── safety.md                   # Sicherheitskonzept, verbindlich
│
├── bridge/                         # Python — spricht mit dem Laufband
│   ├── pyproject.toml
│   ├── src/deadrun_bridge/
│   │   ├── __main__.py             # CLI: --source ble|sim|replay --port 8765
│   │   ├── protocol.py             # Decoder, aus run_pitpat_v2.py übernommen
│   │   ├── ble.py                  # bleak, Reconnect, Watchdog
│   │   ├── server.py               # WebSocket, JSON-Broadcast
│   │   ├── recorder.py             # CSV-Mitschnitt jeder Session
│   │   └── sim.py                  # synthetische Telemetrie
│   ├── tools/packet_explorer.py    # 48 Bytes live als Hex-Grid, Änderungen markiert
│   └── tests/                      # Decoder-Tests gegen echte Mitschnitte
│
├── web/                            # Babylon.js — das Spiel
│   ├── package.json  tsconfig.json  vite.config.ts  index.html
│   ├── public/assets/              # models/ textures/ audio/ env/ luts/
│   └── src/
│       ├── main.ts                 # Bootstrap, Engine-Wahl WebGPU/WebGL2
│       ├── telemetry/
│       │   ├── types.ts            # TelemetrySample, TelemetrySource
│       │   ├── websocket.ts        # Python-Bridge
│       │   ├── webbluetooth.ts     # navigator.bluetooth + Decoder in TS
│       │   ├── protocol.ts         # derselbe Decoder wie Python, portiert
│       │   ├── sim.ts   replay.ts
│       │   └── smoothing.ts        # Filter + Interpolation
│       ├── core/
│       │   ├── clock.ts            # fixer Timestep, Frame-Budget
│       │   ├── events.ts           # typisierter Event-Bus
│       │   └── save.ts             # IndexedDB: Sessions, Supplies, Basis
│       ├── game/
│       │   ├── director.ts         # Pacing: wie schnell ist die Horde
│       │   ├── horde.ts            # Abstandsmodell, Bedrohungsstufe
│       │   ├── mission.ts          # YAML-Runner
│       │   ├── loot.ts   scoring.ts
│       ├── render/
│       │   ├── scene.ts            # Szenenaufbau, Nebel, IBL
│       │   ├── camera.ts           # FP-Kamera, Kopfbewegung, FOV-Kick
│       │   ├── track.ts            # Streckensegmente, Streaming, Recycling
│       │   ├── props.ts            # Thin Instances, LOD
│       │   ├── lighting.ts         # Lichtregeln, ein Schattenwerfer
│       │   ├── postfx.ts           # Pipeline, LUT, Glow
│       │   └── zombies.ts          # wenige skinned Meshes, nur nah
│       ├── audio/
│       │   ├── mixer.ts            # Musik-Layer nach Bedrohungsstufe
│       │   ├── voice.ts            # Funkstimme, Ducking
│       │   └── spatial.ts          # Horde von hinten
│       ├── ui/                     # React: HUD, Menü, Basis, Statistik
│       └── content/missions/       # YAML-Missionen
│
└── recordings/                     # CSV-Mitschnitte (gitignored)
```

**Abhängigkeiten bewusst schlank:** `@babylonjs/core`, `@babylonjs/loaders`,
`@babylonjs/materials`, React für das Overlay, `vitest` für Decoder- und Pacing-Tests.
Kein Havok, kein `@babylonjs/gui` (React kann das besser), kein Editor-Runtime.

---

## 6. Der Decoder existiert doppelt — und das ist Absicht

Weil Web Bluetooth den BLE-Stream direkt im Browser liest, muss der Paket-Decoder in Python
*und* in TypeScript existieren. Statt dem stillen Auseinanderlaufen dieser beiden vorzubeugen
zu hoffen: **die Testfälle sind gemeinsam.** Eine Datei mit Rohpaketen und erwarteten
Ergebnissen (`docs/protocol_fixtures.json`) wird von beiden Testsuites gelesen. Ändert sich
das Protokollwissen, ändert sich eine Datei, und beide Seiten schlagen an derselben Stelle
fehl. Klein, aber es rettet später Stunden.

---

## 7. Stand der Protokoll-Kenntnis

Aus `run_pitpat_v2.py`, unverändert gültig:

| Feld | Position | Sicherheit |
|---|---|---|
| BLE-Adresse | `C4:A9:B8:7A:F9:4D` | fix |
| Notify-Characteristic | `0000fba2-…-00805f9b34fb` | fix |
| Header | `68 34` | sicher |
| Geschwindigkeit | Bytes 3–4, BE, /1000 → km/h | **sicher** (`13 88` = 5,0) |
| Laufzeit | Byte 10 (Sek.) + Byte 11 (Bruchteil) | plausibel — **Überlauf bei 255 muss behandelt werden** |
| Distanz | Bytes 20–21 | Einheit **unklar** |
| Kalorien | Bytes 22–23 | **Kandidat** |
| Status/Runde | Bytes 18–19 | **unklar** |
| Schritte, Steigung, Motorlast | ? | laut Referenz-Repo im Protokoll vorhanden |

Referenz: `azmke/pitpat-treadmill-control` (Dash-Webapp, Modell T01/BA04) — belegt außerdem,
dass das Gerät **Schreib-Kommandos** annimmt: Start, Pause, Stopp, Speed ±0,1, Steigung.
Für uns erst in M6 relevant, und nur unter den Bedingungen in §8.

---

## 8. Sicherheit — nicht verhandelbar

Gehört als `docs/safety.md` ins Repo und wird vor M4 implementiert, nicht danach:

- **Sicherheitsclip immer benutzen.** Das Spiel erinnert beim Start daran.
- **Bildschirm nach vorne, auf Augenhöhe.** Kein UI-Element darf einen Blick nach unten
  erfordern.
- **Motion Sickness ernst nehmen.** Kameraschwanken, FOV-Kick, Bildschirm-Shake und
  Bildstörung bekommen jeweils einen Regler und sind per Default schwach.
- **BLE-Abbruch pausiert das Spiel.** Sonst rennt die Horde weiter, während du längst stehst.
- **Falls das Spiel je das Band steuert** (M6, die Kommandos existieren): nur als ausdrücklich
  eingeschaltete Option, mit hartem Maximaltempo aus der Konfiguration, Rampen von höchstens
  0,1 km/h pro Sekunde, keine Erhöhung ohne 3 Sekunden Vorwarnung, sofortiger Stopp bei
  Verbindungsverlust oder 5 Sekunden ohne Reaktion.

---

## 9. Meilensteine

| # | Ziel | Ergebnis | Aufwand |
|---|---|---|---|
| **M0** | Fundament & Wahrheit | Repo-Skelett, Vite + Babylon 9 läuft, `packet_explorer.py` neben dem Gerätedisplay, `docs/protocol.md` beantwortet Distanz, Kalorien, Schritte, Zeit-Überlauf. Dazu **eine erste Perf-Messung** auf dem T490 | 1–2 Abende, davon einer auf dem Band |
| **M1** | Telemetrie-Schicht | Bridge mit WebSocket + Recorder; im Web alle vier Quellen hinter einer Schnittstelle, Glättung, Debug-Overlay mit Live-Graph. **Ab hier ist das Band zum Entwickeln optional** | 2–3 Abende |
| **M2** | Szene & Bewegung | Endlose Straße aus recycelten Segmenten, FP-Kamera, Bewegung hängt an echter Telemetrie. Grau und hässlich, aber es fühlt sich zum ersten Mal wie Laufen an. **Perf-Budget aus §2 gegen die Realität geprüft** | 2–3 Abende |
| **M3** | Out-4-Blood-Look | Lichtsetzung, Nebel, nasser Asphalt, Post-Pipeline, LUT, Glow. Der visuell riskanteste Abschnitt — hier zeigt sich, was die UHD 620 hergibt | 3–5 Abende |
| **M4** | Bedrohung | Director, Horde als Abstandsmodell, vier Bedrohungsstufen, positionaler Sound, Musik-Layer, React-HUD. Erste echte 20-Minuten-Session | 3–4 Abende |
| **M5** | Fortschritt | YAML-Missionen, Funkstimme, Supplies, Basis, Statistik über Sessions, IndexedDB | offen |
| **M6** | Ausbau | Web-Bluetooth-Feinschliff, mehr Strecken und Wetter, eigene Musik, optional Band-Steuerung (nur unter §8) | offen |

Die Reihenfolge ist bewusst so: **M0 und M1 zuerst**, weil ohne verlässliche Daten und ohne
Simulator jeder späteren Schritt teurer wird. **M2 vor M3**, weil „es bewegt sich richtig"
mehr motiviert als „es sieht gut aus und steht still" — und weil die Perf-Zahl aus M2 den
Kunstumfang in M3 überhaupt erst festlegt.

---

## 10. Nächster Schritt

Konkret, in dieser Reihenfolge:

1. **Repo-Skelett anlegen** — die Struktur aus §5, plus `pyproject.toml`, `package.json`,
   `tsconfig.json`, `vite.config.ts`, `.gitignore`. `run_pitpat_v2.py` wandert unverändert
   nach `bridge/src/deadrun_bridge/protocol.py`.
2. **Perf-Baseline** — eine Babylon-Szene mit realistischem Aufbau (ein Schattenlicht, drei
   Punktlichter, Nebel, volle Post-Pipeline, ~300k Dreiecke) und einem fps-Zähler. Du lässt
   sie eine Minute auf dem T490 laufen, das Ergebnis kommt in `docs/perf.md`. Diese Zahl
   bestimmt alles Weitere.
3. **`packet_explorer.py`** — alle 48 Bytes live als Hex-Grid, veränderliche Bytes markiert.
   Du läufst fünf Minuten, liest nebenher das Gerätedisplay ab, wir gleichen ab und füllen
   `docs/protocol.md`.

Danach ergibt sich M1 von selbst.
