# Performance-Messungen — T490

Stand: 2026-08-28. Erste Messung laut `docs/PLAN.md` §2/§10 — **die Zahl, die
entscheidet, wie viel Optik in M3 realistisch ist.**

## Baseline-Messung #1 (M0)

**Hardware:** ThinkPad T490, Intel UHD Graphics 620 (WhiskeyLake-U)
**Browser/Fenster:** ~Vollbild (genaue Auflösung nicht gemessen, vermutlich nahe
nativer Bildschirmauflösung)
**Renderer:** WebGL2 (`EngineFactory.CreateAsync`, kein WebGPU verfügbar/gewählt)

**Szenenaufbau** (`web/src/render/scene.ts`):
- 1 schattenwerfendes Licht (`DirectionalLight` + `ShadowGenerator`, 1024er
  Exponential-Shadow-Map)
- 3 farbige Punktlichter ohne Schatten
- Exponentieller Nebel (`FOGMODE_EXP2`)
- `DefaultRenderingPipeline` komplett aktiv: Bloom, FXAA, Vignette, Filmkorn,
  chromatische Aberration
- ~295.000 Dreiecke via Thin Instances (36× TorusKnot, 64×64 Segmente)
- 1 Boden-Mesh (PBR-Material)

**Ergebnis:**

| Messwert | Wert | Budget (§2) | Status |
|---|---|---|---|
| fps | **45** | 60 (stabil) | ❌ unter Ziel |
| Draw Calls | **11** | < 150 | ✅ weit im Budget |
| Dreiecke | ~295.000 | < 400.000 | ✅ im Budget |

## Interpretation

Draw Calls sind extrem niedrig (11) — die Geometrie ist also **nicht** der
Flaschenhals. Bei so wenigen Draw Calls und trotzdem nur 45 statt 60 fps liegt
die Vermutung nahe, dass die **Post-Processing-Pipeline** (fünf Effekte
gleichzeitig, jeder ein Full-Screen-Pass) und/oder die Shadow-Map-Berechnung
die Kosten verursachen — ein typisches Muster für Intel-UHD-620-Klasse-GPUs,
die bei Pixel-/Fill-Rate-lastigen Effekten schneller einbrechen als bei
Geometrie.

**Für M3 bedeutet das:** Nicht alle fünf Post-Effekte gleichzeitig in voller
Stärke einplanen. Kandidaten zum Abspecken/Deaktivieren, sobald M3 ansteht:

1. Chromatische Aberration und Filmkorn zuerst streichen (am wenigsten
   spielrelevant, rein kosmetisch)
2. Auflösung testweise auf 1280×720 (Fallback aus §2) — prüfen, ob das allein
   schon 60 fps bringt, bevor Effekte geopfert werden
3. Falls das nicht reicht: Shadow-Map-Auflösung reduzieren oder Bloom-Qualität
   senken

## Offene Punkte für eine Folgemessung

- Exakte Fensterauflösung protokollieren (diesmal nur "fast Vollbild")
- Einzelne Post-Effekte isoliert durchmessen (nur Bloom, nur FXAA, ...), um den
  eigentlichen Kostentreiber zu identifizieren statt zu raten
- Fallback-Auflösung 1280×720 separat messen
- WebGPU-Pfad testen, falls/sobald verfügbar (aktuell lief WebGL2)
