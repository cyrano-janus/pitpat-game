# DEADRUN

Zombie-Runner fürs PitPat DeeRun Walking Pad. Siehe `docs/PLAN.md` für den
Projektplan und `docs/protocol.md` für den aktuellen Stand des BLE-Protokolls.

## Bridge (Laufband-Anbindung)

```bash
cd bridge
python -m venv .venv && source .venv/bin/activate   # oder das .venv im Repo-Root nutzen
pip install -e .
python -m deadrun_bridge --address C4:A9:B8:7A:F9:4D
```

Telemetrie wird live angezeigt und nach `recordings/session.csv` geschrieben.
Steuerung testen (**bewegt das Band physisch** — Sicherheitsclip einstecken,
niemand steht drauf):

```bash
python -m deadrun_bridge --start 1.0 --confirm-motion
python -m deadrun_bridge --stop
```

Tests: `pytest bridge/tests/`

## Web (Spiel-Grundgerüst)

```bash
cd web
npm install
npm run dev      # http://127.0.0.1:5173
npm test         # vitest
```

Telemetrie-Quelle per URL-Parameter wählbar (siehe `web/src/main.ts`):

- `?source=sim` (Standard) — Pfeiltasten hoch/runter steuern km/h, kein Bridge-Prozess nötig
- `?source=replay` — spielt `web/public/recordings/sample_session.csv` ab (echte, umdecodierte Aufzeichnung)
- `?source=websocket&url=ws://localhost:8765` — verbindet sich mit der Bridge

Für die WebSocket-Quelle muss der Bridge-Server laufen:

```bash
cd bridge
python -m deadrun_bridge.server --source sim        # ohne Hardware
python -m deadrun_bridge.server --source ble         # mit echtem Laufband
```

## Status

- ✅ Telemetrie lesen (Distanz, Kalorien, Laufzeit, Status) — verifiziert
- ✅ Start/Stop/Pause per BLE-Write — verifiziert
- ✅ Vite+Babylon9-Grundgerüst, Perf-Baseline gemessen (siehe `docs/perf.md`)
- ✅ Telemetrie-Schicht (Sim/Replay/WebSocket-Quellen, Glättung, Debug-Graph) — M1
- ✅ Szene & Bewegung (recycelte Streckensegmente, FP-Kamera an Telemetrie gekoppelt) — M2
- ✅ Out-4-Blood-Look, erster Durchgang (Nebel, 1 Schattenlicht, 3 farbige Punktlichter, Glow, Post-Pipeline ohne Grain/chrom. Aberration) — M3
- ✅ Bedrohung, erster Durchgang (Director/Horde-Abstandsmodell, 4 Bedrohungsstufen mit visuellem Feedback, prozedurale Audio-Platzhalter, React-HUD) — M4
- ✅ Fortschritt, erster Durchgang (Supplies-Sammlung, IndexedDB-Speicherung, Basis-Statistik-Ansicht) — M5, ohne Missionen/YAML-Content noch
- ✅ Erste echte CC0-Assets (Straßenrequisiten, Fußschritt-/UI-Sounds) statt Box-Platzhalter — siehe `docs/assets.md`
- ⏳ Ausbau (M6) — noch nicht begonnen, siehe `docs/PLAN.md`
