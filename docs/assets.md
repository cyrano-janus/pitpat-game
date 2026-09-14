# Asset-Herkunft

Stand: 2026-09-14. Echte Assets statt Box-Platzhalter (M5). Alle hier
gelisteten Modelle, Texturen und Klaenge sind CC0 (Public Domain) - siehe
jeweilige `License.txt` neben den Dateien.

**Nicht CC0 sind die Streckendaten** aus OpenStreetMap: sie stehen unter ODbL
und verlangen Namensnennung. Herkunft, Konventionen und Lizenzlage dazu stehen
in `docs/geodata.md`, nicht hier.

## 3D-Modelle

**Quelle:** [Kenney.nl](https://kenney.nl) — "City Kit (Roads)" (v2.1)
**Lizenz:** CC0. Kenney bittet optional um Namensnennung, keine Pflicht.
**Ort:** `web/public/assets/models/city-kit-roads/`

Verwendet:

| Datei | Verwendung in `render/track.ts` |
|---|---|
| `light-curved.glb`, `light-square.glb` | Laternenmasten (abwechselnd) |
| `dumpster.glb`, `construction-barrier.glb`, `construction-cone.glb` | Straßenrand-Requisiten, rotierend pro Segment |
| `electricity-pole.glb` | Hintergrund-Silhouette, alle 2 Segmente |
| `road-straight.glb` | **Versucht und wieder verworfen** (siehe unten) — Boden bleibt das PBR-Material aus M3. |

### Warum die Bodenkacheln nicht funktioniert haben

Kurzer Anlauf genommen: `road-straight.glb` als 1×1m-Kachel im 6×20-Raster
pro Segment (960 Instanzen über `createInstance()`, performant genug).
Ergebnis sah aber "aus wie Bretter, nicht wie eine Straße" — zwei
Ursachen, beide vorher übersehen:

1. **`colormap.png` ist keine Straßentextur, sondern eine reine Farbpalette**
   — Kenneys Standardtrick für Low-Poly-Kits: jedes Mesh zeigt nur auf einen
   schmalen Farbstreifen (grau, orange, blau, ...), keine echte
   Oberflächenzeichnung mit Fahrbahnmarkierung o.ä.
2. **`road-straight` ist Teil eines modularen Straßensystems**, nicht eine
   freistehende Asphalt-Kachel — das Kit hat eigene Rand-/Bordstein-Teile
   (`road-side`, `road-crossing`, ...). Eine echte Straße zusammenzubauen
   bräuchte die richtige Kombination mehrerer Teiletypen, nicht das
   Wiederholen eines einzigen quadratischen Stücks. Identische quadratische
   Platten mit sichtbaren Kanten aneinandergereiht sehen praktisch immer wie
   Dielen/Bretter aus, unabhängig von der Farbe.

**Lehre für zukünftige Kit-Assets:** Vor dem Kacheln/Wiederholen eines Teils
erst die Textur selbst ansehen (Palette vs. echte Oberfläche) und prüfen,
ob es als Kit für ein zusammengesetztes System gedacht ist (Namen wie
"-side", "-corner", "-end" sind ein Hinweis) statt als frei wiederholbare
Einzelkachel.

**Wichtig — externe Textur:** Die `.glb`-Dateien aus diesem Kit betten ihre
Textur NICHT ein, sondern referenzieren sie per relativem URI
(`"uri": "Textures/colormap.png"`, alle Modelle teilen sich dieselbe Datei).
Ohne `Textures/colormap.png` im selben Ordner wirft Babylons glTF-Loader
einen `RuntimeError` beim Laden ("Fallback texture was used" + Reject),
was den kompletten Bootstrap-Promise-Chain scheitern lässt → schwarzer
Bildschirm, keine Fehleranzeige im Spiel selbst (nur in der Browser-Konsole).
Beim Extrahieren weiterer Modelle aus diesem oder ähnlichen Kits immer auch
`Models/GLB format/Textures/*` mitkopieren.

**Wichtig — Skalierung:** Die Modelle sind in Kenneys eigenem, sehr kleinem
Kit-Raster exportiert (Laterne z. B. nur 0,675 Einheiten hoch, Mülltonne
0,37 m lang), nicht 1 Einheit = 1 Meter. `PROP_SCALE = 4.5` in `track.ts`
gleicht das aus, kalibriert auf eine ~3 m hohe Straßenlaterne relativ zur
1,7 m Augenhöhe der Kamera. Bei weiteren Modellen aus demselben Kit sollte
dieser Faktor passen; bei Modellen aus anderen Kits neu prüfen (Bounding-Box
lässt sich ohne Renderer direkt aus der glTF-JSON auslesen, siehe
`accessors[...].min/max` im eingebetteten JSON-Chunk der `.glb`-Datei).

## Gebäude/Fassaden

**Quelle:** Kenney.nl — "City Kit (Commercial)" (v2.1)
**Lizenz:** CC0
**Ort:** `web/public/assets/models/city-kit-commercial/`

Generischer Stadt-Look für die endlose Gerade — die Strecke ohne Geodaten.
Strecken mit echtem Grundriss beziehen ihre Gebäude stattdessen als
extrudierte Umrisse aus OpenStreetMap (`docs/geodata.md`); dieses Kit bleibt
die Kulisse für alles, wofür es keine Geodaten gibt.
Sechs `low-detail-building-*`-
Varianten (a, b, c, d, e, h) als Häuserzeile hinter den Straßenrequisiten
(`render/track.ts`, `buildBuildingRow()`), pro Segment 8 Gebäude je Seite,
Variante rotiert deterministisch durch. Gleiches Farbpaletten-Prinzip wie
bei City Kit Roads (`colormap.png` = Farbstreifen, keine echte Fassaden-
zeichnung) — Fensteroptik kommt aus der Modell-Geometrie, nicht aus der
Textur. Kein Schattenwurf (reine Hintergrund-Silhouette im Nebel).

## Bodentextur

**Quelle:** [Poly Haven](https://polyhaven.com) — "Square Cobblestone" (1K, JPG)
**Lizenz:** CC0
**Ort:** `web/public/assets/textures/square_cobblestone/`

Echtes Kopfsteinpflaster als nahtlos kachelbare PBR-Textur (Diffuse + Normal
+ ARM/AO-Roughness-Metal gepackt) auf der durchgehenden Boden-Ebene pro
Segment (`render/track.ts`, `createGroundMaterial()`) — löst das oben
beschriebene Kit-Kachel-Problem sauber: eine Textur, die auf einer
zusammenhängenden Fläche wiederholt wird, statt vieler einzelner
Mesh-Kacheln mit sichtbaren Kanten. `uScale`/`vScale` grob auf ~1,2 m reale
Kantenlänge pro Textur-Kachel geschätzt (keine exakten Maßangaben von Poly
Haven, nach Augenmaß der Steingröße kalibriert). `roughness = 0.6` als
Multiplikator auf den Textur-Rauheitskanal für einen dezenten nassen Glanz,
`metallic = 0` (kein Metall).

~2,7 MB für die drei 1K-Texturen zusammen.

## Audio

**Quelle:** Kenney.nl — "Impact Sounds" (Fußschritte) und "UI Audio"
**Lizenz:** CC0
**Ort:** `web/public/assets/audio/`

| Datei(en) | Verwendung in `audio/mixer.ts` |
|---|---|
| `footsteps/footstep_concrete_000-004.ogg` | Schritte-Layer, hörbar ab "Verfolgung" |
| `ui/click1.ogg` | Supply gesammelt |
| `ui/switch1.ogg` | Bedrohungsstufe wechselt |

**Weiterhin prozedural (Platzhalter, keine echten Assets):** Ambient-Drone,
Tension-Noise, Herzschlag (siehe `audio/mixer.ts`) und der positionale
Horde-Sound (`audio/spatial.ts`). Für ein "Horde"-Geräusch (Kreischen,
Keuchen) wurde auf Kenney.nl nichts Passendes gefunden — Freesound.org hätte
vermutlich mehr, verlangt aber einen Account/API-Key zum Download, den diese
Session nicht hat.

## Gesamtgröße

~3,0 MB für alle bisher eingebundenen Assets zusammen (Modelle + Audio +
Bodentextur + Gebäude) — weit unter dem 60-MB-Budget aus `docs/PLAN.md` §2.

## Offene Punkte für eine Folgesession

1. Horde-Sound (Kreischen/Keuchen) — Freesound-Zugang oder andere CC0-Quelle
2. Gebäude/Fassaden für die Straßenrand-Silhouette (aktuell nur Requisiten,
   keine Architektur)
3. `.env`-IBL-Datei für den Plan-Baustein "kleine .env-IBL-Datei fürs
   Grundstimmung" — Poly Havens API liefert passende Nacht-HDRIs
   (z. B. `blaubeuren_night`), aber Babylon braucht dafür entweder das
   `.env`-Format oder laedt `.hdr` direkt zur Laufzeit als `HDRCubeTexture`
   (letzteres ungetestet in diesem Projekt)
4. Boden aus echten Assets: entweder die richtigen Kit-Teile (Mitte + Rand)
   korrekt kombinieren, oder eine eigene, gestreckte Fahrbahn-Textur mit
   Markierungen suchen/erstellen statt der Palette
