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
| Springen / Gleiten | Leertaste (halten) | Sprung-Knopf |
| Menü / Karte | Tab / M | ☰ |

## Starten (für Entwickler)

```bash
cd faarwen
npm install
npm run dev        # Spiel unter http://localhost:5173
npm run build      # fertige Dateien in dist/
npm test           # automatischer Spieltest (nach build)
```

Nützliche Zusätze an der Adresse: `?neu` (neuer Spielstand), `?q=low|mid|high|ultra` (Grafikstufe),
`?bunt` (alle Viertel schon farbig, zum Anschauen), `?stream` (Cloud-Modus).

## Technik in Kürze

- **Babylon.js 9** (nur die nötigen Teile → 330 KB komprimiert), TypeScript, Vite.
- **Keine fremden Grafiken:** Alles (Häuser, Figuren, Autos) wird beim Start aus Code gebaut → keine Lizenzfragen, schnelles Laden.
- **Eigener Anime-Shader:** harte Licht-Stufen, Randlicht, Augen direkt im Shader, Farbsättigung pro Viertel.
- **Für Handys gebaut:** Wenige Zeichenaufrufe (alle Figuren zusammen ~10), automatische Grafikstufe, dynamische Auflösung.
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
