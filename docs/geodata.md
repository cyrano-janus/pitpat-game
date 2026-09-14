# Geodaten — echte Strecken aus OpenStreetMap

Woher die Streckendaten kommen, wie sie aussehen und wie eine neue Strecke
entsteht. Die Spielmechanik dazu steht in `docs/PLAN.md`, die Herkunft der
3D-Assets in `docs/assets.md`.

## Herkunft und Lizenz

**Quelle:** OpenStreetMap, über die Overpass-API.
**Lizenz:** Open Database License 1.0 (ODbL). Die Overpass-Antwort sagt es
selbst mit: *„The data included in this document is from
www.openstreetmap.org. The data is made available under ODbL."*

Namensnennung steht an vier Stellen, bewusst redundant:

1. Im `attribution`-Block **jeder** Streckendatei — so reist sie mit, auch
   wenn jemand nur die JSON kopiert. Ein Test hält das fest
   (`core/route/validate.test.ts`, „Namensnennung fehlt"), damit sie nicht
   irgendwann still wegfällt.
2. `web/public/routes/LICENSE.txt`, direkt neben den Daten.
3. Auf der Kartenansicht und im Briefing-Bildschirm.
4. Hier.

**Nicht abschließend geklärt und hier ausdrücklich offen:** ob eine erzeugte
`routes/*.json` juristisch eine *Derivative Database* ist (dann greift die
Share-alike-Pflicht) oder ein *Produced Work* (dann nur Namensnennung). Die
Einschätzung ist „eher Derivative Database", weil die Datei eine umgerechnete,
aber strukturerhaltende Auswahl aus der Datenbank ist — das ist eine
Einschätzung, keine Auskunft. Der Ausweg ist, der strengeren Lesart zu folgen:
die Streckendateien liegen mit ODbL-Hinweis neben sich selbst, dann muss die
Frage nicht entschieden werden. Vor einer Veröffentlichung gehört sie geprüft.

Der Overpass-Cache (`web/tools/route/.cache/`) ist eine unveränderte
Teilkopie der Datenbank und gehört nicht ins Repo.

## Koordinaten

Lokale ENU-Ebene um einen **fest in der Spec eingetragenen** Ankerpunkt:

| | |
|---|---|
| `x` | Ost, Zentimeter |
| `z` | Nord, Zentimeter |
| Ursprung | der Anker aus der Spec |

Der Anker wird **nicht** aus der Bounding-Box berechnet. Sonst verschieben
sich bei jedem Neubau sämtliche Koordinaten, und der `git diff` einer
Streckenänderung ist wertlos.

**Ganzzahlige Zentimeter**, nicht Gleitkomma. Zwei Gründe: JSON schreibt
Zahlen als Text (`"1234"` sind vier Zeichen, `"12.34567890123"` vierzehn), und
Gleitkomma-Ausgabe schwankt je nach Rechenweg im letzten Bit. 1 cm liegt zwei
Größenordnungen unter der Lagegenauigkeit der OSM-Geometrie selbst.

**Genauigkeit der Projektion.** Bei 50° N gilt `mPerDegLat ≈ 111 229 m/°` und
`mPerDegLon ≈ 71 696 m/°`. Der einzige nennenswerte Fehler ist das am Anker
konstant gehaltene `cos φ`; er wächst mit `tan φ · Δφ` und liegt in den Ecken
eines 2 × 2 km großen Ausschnitts unter 0,3 m. UTM wäre in Zone 32 bei
Wiesbaden schlechter (~0,36 m/km durch den Maßstabsfaktor) und bräuchte eine
Bibliothek.

**Händigkeit ist eine Fehlerquelle.** ENU ist rechtshändig, Babylon
linkshändig — eine naive Achsenzuordnung spiegelt die Welt, und alle
Landmarken lägen auf der falschen Seite. Deshalb trägt jede Datei
`axis.signedAreaM2`: das Vorzeichen kodiert die Umlaufrichtung, und Karte und
3D-Welt müssen dasselbe ergeben.

## Was aus OSM tatsächlich kommt

Abgefragt am 14.09.2026 für den Wiesbadener Kurpark
(`way/1066012396`, `leisure=park`, Ausdehnung rund 520 × 220 m),
Bounding-Box 50,0832–50,0858 N / 8,2470–8,2550 O. Die folgenden Punkte sind
**gemessen, nicht vermutet** — sie widerlegen zwei naheliegende Annahmen:

**Die meisten Parkwege haben keinen Namen.** Von 121 Wegen im Ausschnitt
tragen **11** ein `name`-Tag, und die meisten davon gehören zur
Sonnenberger Straße am Parkrand. Im Park selbst sind es „Am Warmen Damm",
„Kurhausplatz" und „Nizzaplätzchen". Folge: Straßenbeschilderung trägt hier
wenig, die Ortsinformation kommt aus den **Landmarken**.

Wegetypen im Ausschnitt: `footway` 66, `service` 37, `steps` 12, `path` 5,
`pedestrian` 1. Die zwölf Treppen sind der Grund, warum das Werkzeug bei
`highway=steps` in einer Streckenliste warnt — Treppen auf einem
Laufband-Rundkurs sind fast immer ein Fehler in der Way-Liste.

**Benannte Objekte sind überwiegend Wege mit `building`, nicht Knoten mit
`amenity`.** Eine Abfrage nur auf `node["amenity"]["name"]` hätte das Kurhaus
verfehlt:

| Objekt | OSM | Tags |
|---|---|---|
| Kurhaus Wiesbaden | `way/36866422` | `building=public` — **kein** `amenity`, **kein** `tourism` |
| Konzertmuschel | `way/111273589` | `tourism=attraction`, `leisure=bandstand`, `building=yes` |
| Spielbank Wiesbaden | `node/279336236` | `amenity=casino`, `tourism=attraction` |
| Bootsverleih | `node/7932052683` | `amenity=boat_rental` |
| Denkmäler, Büsten | Knoten | `historic=memorial\|monument`, `tourism=artwork` |

Deshalb fragt das Werkzeug `way["building"]["name"]` **und**
`way["name"]["amenity"]` mit ab, nicht nur Knoten.

**Nicht jeder Name taugt als Ansage.** Im Ausschnitt steht unter anderem
„Säulen und Rest vom Portikus des Alten Kurhauses" (47 Zeichen) und
„Toilette im Kurpark, Mitte". Die Regel für `announceable` — benannt, höchstens
30 Zeichen, Art in einer Positivliste — ist an diesen echten Daten geeicht und
in der Spec überschreibbar. Das Werkzeug erfindet keine Ansagen.

**`out geom;` liefert `geometry` *und* `nodes`.** Geprüft: die zurückgegebenen
Wege tragen beide Felder. Der Verketter kann also über ganzzahlige Knoten-IDs
arbeiten, ein Rückfall auf `>;` mit eigenem Knoten-Join ist nicht nötig.

**Die öffentliche Overpass-Instanz ist zeitweise überlastet** und antwortet
dann mit `Dispatcher_Client::request_read_and_idx::timeout` statt mit JSON —
als HTML, nicht als Fehlerstatus. Das Werkzeug muss auf den Inhalt prüfen, nicht
auf den HTTP-Code, und mit Abstand wiederholen. Der Spiegel `overpass.osm.ch`
antwortete mit einem unplausiblen Datenstand (`timestamp_osm_base: "34"`) und
leerem Ergebnis — er ist kein brauchbarer Ausweichweg.

## Vom Wegenetz zum Rundkurs

OSM liefert ein Netz, keine Route. Die Streckenführung steht deshalb in einer
Spec im Repo, und das Werkzeug verkettet sie über **ganzzahlige Knoten-IDs**.

Der Gewinn ist nicht Bequemlichkeit, sondern Prüfbarkeit: passt ein Abschnitt
nicht an seinen Vorgänger, bricht der Bau ab und nennt beide Way-IDs und beide
Knoten. Eine falsch sortierte Liste fällt sofort auf, statt eine geometrisch
falsche Strecke zu erzeugen, die erst im Spiel auffällt.

Verworfen wurde beides Naheliegende: eine automatische Zyklensuche (ein
Park-Wegenetz enthält viele Zyklen; „der schöne Rundkurs" ist eine Bewertungs-,
keine Graphenfrage) und eine extern gezeichnete GPX-Spur (sie liegt meterweise
neben der OSM-Geometrie — im Spiel liefe die Achse dann neben der Wiese statt
darauf).

### Ein Abschnitt ist nicht dasselbe wie ein Weg

Eine bloße Liste von Way-IDs reicht **nicht**. Gemessen am Kurpark: der
längste gefundene Rundkurs von 1091 m berührt zwölf Wege, und **fünf davon
werden nur teilweise durchlaufen** (z. B. 24 von 27 Segmenten bei
`way/144805266`). OSM-Wege sind nicht an Kreuzungen geschnitten, sondern dort,
wo es beim Erfassen passte. Wer nur die Way-ID nennt, bekommt zu viel Weg.

Ein Spec-Eintrag ist deshalb ein **Abschnitt**, kein Weg:

```jsonc
"segments": [
  { "way": 144805266, "from": 1234567890, "to": 9876543210 },
  { "way": 156512316 }   // ohne from/to: der ganze Weg
]
```

`to` eines Eintrags muss der `from` des nächsten sein — die Schließbedingung
bleibt damit ein Ganzzahlvergleich und keine Toleranzfrage. Die Richtung
ergibt sich aus `from`/`to`, das Werkzeug dreht den Weg bei Bedarf selbst.

### Was der Kurpark hergibt

Gemessen am Wegenetz im abgefragten Ausschnitt:

| Wegetypen | Knoten | Kanten | Komponenten | unabhängige Schleifen |
|---|---|---|---|---|
| `footway`, `path`, `pedestrian` | 417 | 419 | 10 | 12 |
| dazu `service` | 611 | 616 | 14 | 19 |
| dazu `steps` | 625 | 640 | 10 | 25 |

Das Netz ist also fast ein Baum mit einer Handvoll Schleifen. Der längste
gefundene **einfache** Rundkurs misst 1091 m bei 437 × 142 m Ausdehnung und
nutzt `footway` und `service`; er besteht ausschließlich aus **unbenannten**
Wegen — die Ortsinformation muss dort vollständig von Landmarken kommen.

**Die naheliegende Diagnose taugt nicht als Vorschlag.** Sucht man je Kante den
kürzesten Zyklus durch sie (Kante entfernen, kürzesten Weg zwischen ihren
Enden suchen), findet man nur Fundamentalzyklen — im Kurpark höchstens 508 m,
obwohl der Park 520 × 220 m misst. Ein `--suggest-loops` muss also nach
**langen** Zyklen suchen, nicht nach kurzen, und bleibt trotzdem ein Vorschlag:
die längste einfache Schleife zu finden ist NP-hart, und die 1091 m oben sind
eine heuristische Untergrenze, kein Optimum.

## Die Wegachse zur Laufzeit

`core/route/path.ts` tastet die Achse beim Laden auf einen konstanten Schritt
neu ab. Danach ist `sampleAt()` ein Indexzugriff ohne Suche. Der Weg dorthin:

1. **Ecken verrunden** (`minCornerRadiusM`, Vorgabe 10 m).
2. Gleichmäßig abtasten.
3. **Nullphasig und zyklisch glätten.**
4. Erneut abtasten — Glätten verkürzt den Ring geringfügig, und die Länge darf
   nicht von der Geometrie abweichen.
5. Blickrichtung aus zentralen Differenzen, als `sin`/`cos` gespeichert.

Jeder dieser Schritte hat einen Grund, der beim Laufen spürbar ist:

- **Catmull-Rom ist verworfen.** Es ist C¹, nicht C² — die *Krümmung* springt
  an jedem Stützpunkt, und genau Krümmungssprünge nimmt das
  Gleichgewichtsorgan als Stoß wahr. Es überschwingt außerdem an spitzen Ecken
  nach außen und beult *Geraden* aus, wenn OSM-Knoten leicht versetzt liegen.
- **Der Filter ist symmetrisch**, also nullphasig. Ein kausaler Filter wie der
  EMA in `telemetry/smoothing.ts` läuft nach und versetzt die Kamera in Kurven
  nach außen. Die Route ist offline bekannt — wir dürfen in die Zukunft
  schauen.
- **Der Filter läuft zyklisch** über den Ringschluss. Sonst bleibt genau eine
  Stelle pro Runde ungeglättet, und dort ruckt es bei jedem Rundenwechsel.
- **Richtungen werden als `sin`/`cos` gespeichert**, nicht als Winkel. Winkel
  direkt zu interpolieren erzeugt am ±π-Schnitt eine volle 360°-Drehung
  innerhalb eines Meters.
- **Der Mindestradius ist keine Kosmetik.** Wird er kleiner als die halbe
  Fahrbahnbreite, schlägt beim Bandaufbau der Innenrand um und die Fahrbahn
  verknotet sich. Kurvenglättung und Bandgeometrie hängen am selben Parameter.

Gemessen an einem Kreis mit 100 m Radius schrumpft die Glättung den Ring um
0,42 m (0,07 %) — die Testtoleranzen sind darauf ausgelegt.

## Gebäudehöhe

Kaskade von sicher nach geraten: `height` → `building:levels × 3,0 m` →
Vorgabe je `building`-Wert, plus ±15 % deterministische Streuung aus einem
Hash der OSM-ID. Deterministisch, nicht `Math.random()` — `render/track.ts`
macht es mit `(i * 37) % (Math.PI * 2)` schon richtig vor, und der Grund gilt
hier genauso: dieselbe Datei muss bei jedem Bau dieselbe Welt ergeben.

Die 3,0 m Geschosshöhe sind **unsere Annahme, kein OSM-Datum**. Jedes Gebäude
trägt deshalb `heightSource`, und `build.buildingsWithoutHeightTag` hält den
Anteil geschätzter Höhen fest. Die Vermutung bleibt als Vermutung sichtbar.

**Keine Geländehöhe.** OSM enthält keine Topografie; das wäre eine zweite
Quelle mit eigener Lizenz. Die Strecke ist flach. Passt ohnehin:
`docs/protocol.md` belegt, dass das Gerät keinen Steigungsmotor hat.

## Triangulierung zur Bauzeit

Flächen (Wasser, Wiese, Wald) sind konkav und haben Löcher, brauchen also eine
Triangulierung. Babylons `PolygonMeshBuilder` verlangt dafür `earcut`, und
**`@babylonjs/core` bringt das nicht mit**: `Meshes/polygonMesh.js` benutzt den
Bezeichner als freie globale Referenz ohne Import (`earcutInjection = earcut`),
ein Aufruf ohne Injektion wirft einen `ReferenceError`, der nicht nach
fehlender Abhängigkeit aussieht.

`docs/PLAN.md` §5 hält die Laufzeitabhängigkeiten bewusst auf vier Pakete.
Also trianguliert das **Werkzeug**, und die Datei liefert fertige Indizes.
Gebäude brauchen das nicht: aus 1,7 m Augenhöhe im Nachtnebel sieht man nie
ein Dach, nur Wände — und eine Wand ist zwei Dreiecke pro Umrisskante.

## Was der erste gebaute Kurpark ergeben hat

Gebaut am 14.09.2026 aus `tools/route/routes/wiesbaden-kurpark.route.json`.
Alles hier ist gemessen, nicht geschätzt:

| | |
|---|---|
| Achse | 68 → 57 Punkte nach Vereinfachung, **1090,5 m** |
| Gespielte Runde | **1053,9 m** — siehe unten |
| Kulisse | 70 Gebäude, 3 Flächen, 21 Landmarken |
| Dateigröße | 19 kB |
| Geometrie im Spiel | 5 Meshes, 4980 Dreiecke, 37 ms Aufbau |

**Die gespielte Runde ist 3,3 % kürzer als die OSM-Polylinie.** 1090,5 m
stehen in der Datei, 1053,9 m läuft man. Die Differenz entsteht fast
vollständig beim Glätten, nicht beim Verrunden der Ecken — der Mindestradius
von 4 bis 30 m ändert an der Länge nur 8 m. Das HUD zeigt die *gespielte*
Länge; die Datei beschreibt die Geometrie, aus der sie entsteht.

**Der Rundenschluss muss gedreht werden.** Die Abschnittsliste der
Schleifensuche begann ausgerechnet in einer Ecke: **87,7 Grad** Nahtwinkel,
also ein sichtbarer Knick bei jedem Rundenwechsel. Der Startpunkt einer
Schleife ist frei wählbar, also dreht das Werkzeug den Ring auf die geradeste
Stelle — hier um 3 Punkte, und der Nahtwinkel fällt auf **1,4 Grad**.

**Die Gierratenbegrenzung sättigt, aber vernachlässigbar.** Bei 12 km/h und
8 m Vorausblick verlangt die Strecke höchstens 49 Grad/s; die Grenze aus
`docs/PLAN.md` §8 liegt bei 45. Betroffen sind **0,3 % der Strecke** an einer
einzigen Stelle bei s ≈ 402 m. Dort schaut die Kamera für wenige Meter nicht
ganz dorthin, wo die Route hinführt. Ob das beim Laufen auffällt, ist nicht
geprüft — das entscheidet sich auf dem Band, nicht hier.

**Das Lichtbudget gilt unverändert.** Die drei farbigen Punktlichter aus
`docs/PLAN.md` §2 sitzen auf der geraden Strecke fest auf Segmenten. Eine
Route hat keine Segmente, also wandern sie mit der Bogenlänge voraus. Es
bleiben drei, unabhängig davon, wie lang die Runde ist.

**Der Schwerpunkt ist für große Flächen ein untauglicher Maßstab.** Der erste
Bau unterschlug den Weiher, und die Vermutung „vermutlich eine
Multipolygon-Relation" war falsch: er ist ein gewöhnlicher Way. Er fiel raus,
weil der Kulissenfilter den *Schwerpunkt* des Umrisses maß — bei einem
86-Punkte-Teich liegt der 314 m von der Strecke entfernt, während sein Ufer
sie fast berührt. Gemessen wird seither der nächstgelegene Umrisspunkt. Für
kleine Gebäude macht das keinen Unterschied, für Flächen den ganzen:

| | vorher (Schwerpunkt) | nachher (nächster Punkt) |
|---|---|---|
| Gebäude | 70 | **161** |
| Flächen | 3 | **11** |
| Landmarken | 21 | **31** |
| Datei | 19 kB | 45 kB |

Erst damit sind Weiher, Kuranlagen, Bowling Green und Warmer Damm in der
Kulisse — und ein Gebäude steht 1 m neben dem Weg.

## Warum eine Route eine eigene Kulisse braucht

Die erste spielbare Fassung sah schlecht aus, und der Grund war nicht die
Leistung, sondern eine fehlende Kunstschicht: `render/routeWorld.ts` hatte
die Geometrie aus `render/track.ts` übernommen, aber nichts von dessen
Ausstattung. Konkret fehlte:

- **Alle Requisiten.** Laternen, Masten und Straßenrand-Requisiten liegen in
  `track.ts`; eine Route rief `loadTrackAssets` nie auf. Damit zog nichts nah
  an der Kamera vorbei — und ohne Nahfeld gibt es kein Tempogefühl.
- **Alles Leuchtende.** Der `GlowLayer` war aktiv, aber kein Objekt der Route
  war emissiv. Er arbeitete ins Leere.
- **Der Boden.** Neben der 6 m breiten Fahrbahn war schlicht nichts. Die
  OSM-Gebäude stehen im Median 122 m seitlich, also jenseits der damaligen
  Nebelgrenze von ~100 m. Man lief durch Schwärze.

Die Kulisse steht jetzt in `render/routeScenery.ts`:

- **Bäume werden gestreut, nicht importiert.** Im Kurpark sind ganze **drei**
  `natural=tree` erfasst, obwohl der Park voll davon ist. Gestreut wird in
  die Dreiecke, die das Werkzeug für die Flächen ohnehin mitliefert — damit
  stehen sie garantiert innerhalb der Wiese. Flächengewichtet, sonst häufen
  sie sich in den kleinen Dreiecken feingliedriger Uferlinien; und mit
  4,5 m Abstand zur Achse, sonst steht einer auf dem Weg.
- **Laternenköpfe sind emissiv, nicht beleuchtet.** Sie leuchten damit
  sichtbar, ohne Lichtbudget zu verbrauchen: die drei echten Punktlichter
  aus `docs/perf.md` bleiben unangetastet, und der GlowLayer hat endlich
  etwas zu tun.
- **Jede Gattung ist eine Mesh mit Thin Instances.** 700 Bäume und 43
  Laternen kosten vier Draw Calls.

Gemessen mit `NullEngine` (`tools/verify.mjs`): **11 Meshes, 98.806
Dreiecke**, 193 ms Aufbau. Ein Viertel des Dreiecksbudgets, weit unter den
150 Draw Calls.

## Die Sichtweite steht in threatFx.ts, nicht in gameScene.ts

`render/threatFx.ts` überschreibt `scene.fogDensity` in **jedem** Bild aus
seinen Presets. Eine Zuweisung in `gameScene.ts` ist wirkungslos — der Wert
dort ist nur der Startwert fürs erste Bild.

Die Dichten sind geöffnet worden, die Form der Eskalation blieb:

| Stufe | vorher | jetzt | Sichtweite |
|---|---|---|---|
| Ruhe | 0,030 | **0,018** | ~170 m |
| Gewittert | 0,038 | 0,023 | ~130 m |
| Verfolgung | 0,045 | 0,028 | ~105 m |
| Griffweite | 0,055 | 0,034 | ~90 m |

Bei EXP2 fällt die Durchlässigkeit mit `exp(-(d·Dichte)²)`; praktisch ist bei
rund `3/Dichte` Schluss. Mit den alten Werten blieb auf einer echten Strecke
jedes Gebäude unsichtbar. Jetzt taucht das Kurhaus auf — und der Nebel wird
zur Anzeige der Bedrohungsstufe, statt nur Stimmung zu sein.

