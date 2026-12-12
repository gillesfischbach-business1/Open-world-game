# Faarwen – Die Farben von Qasrbourg

Ein Open-World-Anime-Spiel für den Browser. Es verbindet **Farbpsychologie** mit dem **Alltag**:
Die Stadt Qasrbourg – halb Luxemburg, halb Orient – verliert ihre Farben, weil die Menschen nur noch Krisen sehen.
Du spielst **Noor** und bringst die Farben zurück, indem du Menschen hilfst.

## Worum geht es?

| Farbe | Viertel | Gefühl | Thema der Aufträge |
|---|---|---|---|
| 🔴 Rot | Souk Hamilius | Mut, Energie | Teuerung, Gemeinschaftsküche |
| 🟠 Orange | Cité Oranger | Wärme, Nähe | Einsamkeit im Alter, Energiearmut im Winter |
| 🟡 Gelb | Campus Belval | Klarheit, Wissen | Falschnachrichten, Messen statt Meinen |
| 🟢 Grün | Gärten von Pétrusse | Wachstum, Hoffnung | Hitzewelle, Bäume pflanzen |
| 🔵 Blau | Grund am Fluss | Ruhe, Vertrauen | Hochwasser 2021, Plastik im Fluss |
| 🟣 Lila | Altstadt Qasr | Fantasie, Würde | Geflüchteter Musiker, Streit im Netz |

Jede Farbe hat zwei Seiten: Blau beruhigt, zu viel Blau macht traurig. Das Spiel erklärt das in der **Farbenlehre** im Menü.

**14 Aufträge** in 7 Teilen, dazu: Farbtropfen und Münzen sammeln, Kleidung kaufen (Kleidung verändert,
wie Menschen dir begegnen und was Dinge kosten), Essen für Energie, Lieferaufträge am Brett auf dem Hauptplatz,
ein eigenes kleines Auto, ein Schirm zum Gleiten, Tag und Nacht, Riesenrad, Windräder und am Ende ein Fest mit Feuerwerk.

## Steuerung

| | Computer | Handy |
|---|---|---|
| Laufen | W A S D (Umschalt = rennen) | linker Daumen |
| Umsehen | Maus ziehen | rechter Daumen |
| Sprechen / Benutzen | E | Knopf **E** |
| Farbpuls | Q | Knopf **PULS** |
| Farbe wählen | 1–6 oder R | Farbrad unten |
| Auto ein/aus | F | Auto-Knopf |
| Springen / Gleiten | Leertaste (halten) | Sprung-Knopf (halten = gleiten mit Schirm) |
| Menü / Karte | Tab / M | ☰ |
| Fotomodus | P | 📷 |

## Starten (für Entwickler)

```bash
cd faarwen
npm install
npm run dev        # Spiel unter http://localhost:5173
npm run build      # fertige Dateien in dist/
npm test           # automatischer Spieltest (nach build)
```

Nützliche Zusätze an der Adresse: `?neu` (neuer Spielstand), `?q=low|mid|s20|high|ultra` (Grafikstufe),
`?bunt` (alle Viertel schon farbig, zum Anschauen), `?diag` (Messanzeige: Bildrate, Dreiecke, Auflösung), `?stream` (Cloud-Modus).

Die Musik wächst mit: Jede zurückgeholte Farbe bringt ein Instrument dazu (Rot Trommel, Orange Flächenklänge, Gelb Zupfen, Grün Flöte, Blau Bass, Lila Glocken).

In den Optionen (☰ → Optionen) lassen sich Wisch-Empfindlichkeit, Blickumkehr, Vollbild und Grafikstufe einstellen.

## Technik in Kürze

- **Babylon.js 9** (nur die nötigen Teile → 330 KB komprimiert), TypeScript, Vite.
- **Keine fremden Grafiken:** Alles (Häuser, Figuren, Autos) wird beim Start aus Code gebaut → keine Lizenzfragen, schnelles Laden.
- **Eigener Anime-Shader:** zwei harte Licht-Stufen mit farbigen Schatten je Tageszeit, Randlicht, Farbabstimmung direkt im Shader, Farbsättigung pro Viertel.
- **Gemalte Texturen ohne Bilddateien:** 16 Materialien (Putz, Sandstein, Ziegel, Schiefer, Holz, Pflaster, Fliesen, Gras …) werden beim Start berechnet (`src/render/textures.ts`).
- **Für Handys gebaut:** Welt in Kacheln (nur das Sichtfeld wird gezeichnet), Feindetails nur in der Nähe, automatische Grafikstufe, Auflösung in festen Stufen.
- **Galaxy S20 FE:** eigene Stufe `s20` (wird automatisch erkannt): 0,85 Megapixel mit 4× Kantenglättung, 60-Bilder-Grenze, keine Nachbearbeitung.
- **Cloud-Modus:** siehe [CLOUD.md](CLOUD.md).

## Ordner

```
src/main.ts          Zusammenspiel aller Teile, Auftrags-Logik
src/world/           Karte, Gelände, Gebäude, Kollision
src/actors/          Spielerin, Menschen, Autos
src/game/            Farben, Aufträge, Gegenstände, Spielstand
src/render/          Shader, Geometrie-Baukasten, Effekte
src/ui/              Oberfläche (HUD, Menüs, Dialoge)
tests/               Spieltest und Bildschirmfotos
```
