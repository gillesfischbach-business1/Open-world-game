# Quellen und Lizenzen

| Inhalt | Quelle | Lizenz |
|---|---|---|
| Kartendaten Belval (Straßen, Gebäude, Flächen) | © OpenStreetMap-Mitwirkende | ODbL 1.0 |
| Texturen (Asphalt, Pflaster, Gras, Putz, Beton, Fassade, Ziegel, Rost, Dachziegel, Kies, Erde, Wellblech, Hausputz) | [Poly Haven](https://polyhaven.com) | CC0 |
| Himmels-Panorama „kloofendal_48d_partly_cloudy_puresky“ | [Poly Haven](https://polyhaven.com) | CC0 |
| Himmel als vorgefilterte .env-Fassung (Handys) – aus demselben Panorama (tools/sky/make_env.js) | Poly Haven | CC0 |
| Modelle: Bank, Strauch, Pflanzkübel | [Poly Haven](https://polyhaven.com) | CC0 |
| Baum-Texturen (Blätter, Rinde) aus „Tree Small 02“ – zu Blätter-Wolken umgebaut (tools/trees/make_leaf_card.py) | [Poly Haven](https://polyhaven.com/a/tree_small_02) | CC0 |
| Straßenfotos von Belval als **Vorlage** (nicht im Spiel enthalten): Fassadenfarben, Fensterbänder, Laternen, Überwege | [Panoramax](https://panoramax.xyz) über [claude-streetview](https://github.com/Rehasher/claude-streetview) | CC-BY-SA 4.0 (Fotos) |
| Fotos der Hochöfen und Gebäude als **Vorlage** (nicht im Spiel enthalten), u. a. „Belval, Héichuewen A“ von GilPe | [Wikimedia Commons](https://commons.wikimedia.org) | CC BY-SA 4.0 / CC0 (Fotos) |
| Straßenfotos (Bahnhof, Rockhal, Hochöfen, Plätze, Maison du Savoir) als **Vorlage** (nicht im Spiel enthalten) | [Mapillary](https://www.mapillary.com) | CC-BY-SA 4.0 (Fotos) |
| Luxemburgische Stimmen | denZLS/luxembourgish-male/female-vits-tts (Zenter fir d'Lëtzebuerger Sprooch, LOD-Daten) | CC BY-NC 4.0 |
| Engine | Babylon.js | Apache 2.0 |
| Physik | Havok für Babylon.js | MIT |

## Figuren und Fahrzeuge
- Fahrzeuge: eigene Modelle aus Code (src/vehicles/carmodels.ts) – die früheren Kenney-Spielzeugautos (CC0) werden nicht mehr verwendet
- **Blëtz** – eigenes Modell, im Code aus Grundformen gebaut (src/player/bletz.ts)
- **Realistische Menschen und Bewegungen:** Microsoft Rocketbox Avatar Library (22 Figuren, Motion-Capture-Animationen) – MIT-Lizenz, © Microsoft, https://github.com/microsoft/Microsoft-Rocketbox (umgewandelt nach glTF, verkleinert)

## Studio-Werkzeuge (nur für die Entwicklung, nicht im Spiel)
Der Agenten-Aufbau und die Arbeitsabläufe in `.claude/` sind teilweise aus diesen Projekten übernommen und ins Deutsche
übertragen bzw. auf Babylon.js angepasst:

| Inhalt | Quelle | Lizenz |
|---|---|---|
| Studio-Ebenen, Abteilungen und Abläufe (Gate-Prüfung, Fehler-Triage, Spieltest-Bericht, Leistungsprofil, Schnelltest, Asset-Abnahme, Veröffentlichung) | [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) – © 2026 Donchitos | MIT |
| Skills systematisches Debuggen, Test zuerst, Verifikation vor Abschluss, parallele Agenten/Worktrees, Code-Review anfordern/empfangen, Branch abschließen | [superpowers](https://github.com/obra/superpowers) – © 2025 Jesse Vincent | MIT |
