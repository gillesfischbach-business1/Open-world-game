# Fehlerliste

Besitz: `produzent`. Einstufung nach Skill `fehler-triage`.
**Schwere** (Wirkung für Spieler): S1 Absturz/lädt nicht/Fortschritt verloren · S2 Kernfunktion kaputt · S3 eingeschränkt, Umweg möglich · S4 Schönheitsfehler.
**Dringlichkeit** (wann beheben): P1 diese Runde · P2 vor dem nächsten Gate · P3 Vorrat · P4 bewusst nicht.
Status: offen · in Arbeit · behoben (Beleg) · geschlossen (vom Menschen bestätigt).

| Nr. | Gemeldet | Quelle | Beschreibung | Schwere | Dringl. | Pod / Besitz | Beleg nötig | Status |
|---|---|---|---|---|---|---|---|---|
| F-001 | 2026-12 | Mensch, Handy-Foto (Galaxy S20 FE, Samsung Internet) | Knopf „E · Ausstiegen“ mit blauen Splittern daneben: falsches Wort, Darstellungsfehler | S3 | P1 | Missionen & Geschichte / `ux-designer`, `autor-luxemburgisch` | Bildschirmfoto Handy-Emulation | behoben (Knopf heißt jetzt „Aussteigen“, src/vehicles/drivecontrols.ts), Handy-Bestätigung offen |
| F-002 | 2026-12 | Mensch | Blëtz macht keine Geräusche mehr, Donnerblitz fehlt | S2 | P1 | Blëtz & Kampf / `kampf-programmierer`, `sound-designer` | Prüfblock (Ereignis → Klang/Effekt) | behoben (Prüfungen „Ton: Pegel bei Blitz + Donner“, „Donnerblitz wirft Menschen um“) |
| F-003 | 2026-12 | Mensch | Springen ist eher ein großer Schritt | S2 | P1 | Blëtz & Kampf / `gameplay-programmierer` | Prüfblock Sprunghöhe | behoben (Prüfung „Sprung: Höhe ≥ 2,2 m“) |
| F-004 | 2026-12 | Mensch | Parkhäuser nicht befahrbar (Klotz mit Paneelen) | S2 | P1 | Fahrzeuge & Fahren / `fahrzeug-programmierer`, `welt-bauer` | Prüfblock Rampe → Ebene | behoben (Prüfung „Parkhaus: Auto fährt die Rampe hoch“; P&R Belval 9 Ebenen) |
| F-005 | 2026-12 | Mensch, Handy-Fotos | Optik „wie 1995“: Sandboden, graugrüne Kistenhäuser mit blauen Fensterquadraten | S3 | P1 | Welt Belval / `umgebungs-kuenstler`, `welt-bauer`, `render-kuenstler` | Bildschirmfotos vorher/nachher, Urteil `kunst-direktion` | behoben, Bestätigung durch den Menschen offen (Orthofoto-Boden, LOD2-Gebäude, Gras nur auf Rasen) |
| F-006 | 2026-12 | Mensch | Sound viel zu synthetisch | S3 | P1 | Audio / `sound-designer` | Lizenzen + Anhören durch den Menschen | behoben, Anhören durch den Menschen offen (echte Aufnahmen, CREDITS.md) |
| F-007 | 2026-12 | Mensch, Handy-Foto | Fahrzeuge matschig (Van-Modelle) | S3 | P2 | Fahrzeuge & Fahren / `fahrzeug-kuenstler` | Vergleichsbild | in Arbeit |
| F-008 | 2026-12 | Mensch | Verkehr wirkt nicht echt | S3 | P2 | Lebendige Stadt / `ki-programmierer` | Prüfblock + Spieltest | behoben, Spieltest offen (Ampeln, Spuren, Busse mit 34 Linien, Tageszeit-Dichte) |

Die Einträge F-001 bis F-008 fassen die Kritik der Ausbau-Runde 2026-12 (Story AAA-BELVAL-01) zusammen.
Die Teams dieser Runde arbeiten bereits daran; Status nach dem Zusammenführen hier nachtragen.
| F-009 | 2026-12 | Prüfung | Polizeiautos halten manchmal ~200 m entfernt | S4 | P3 | Lebendige Stadt / `ki-programmierer` | Prüfblock Abstand | behoben (Wegsuche über das Straßennetz, src/vehicles/roadnav.ts + policenav.ts; Prüfung: Streifenwagen nach 5 s bei 30 m) |
| F-010 | 2026-12 | Prüfung | Einige Busse kreisen an der „Gare routière“ | S4 | P3 | Lebendige Stadt / `ki-programmierer` | Spieltest | behoben (Ankerpunkte je Linie, src/vehicles/busroute.ts; Prüfung: unter 1 Kreis je Linie), Halt „Gare routière (Université)“ fehlt im OSM-Netz |
| F-011 | 2026-12 | Prüfung | Ladebildschirm hochkant: drittes Bild größtenteils verdeckt | S4 | P3 | Oberfläche / `ux-designer` | Bildschirmfoto Handy | offen |
| F-012 | 2026-12 | Prüfung | LOD2-Fassaden aus der Nähe unscharf | S4 | P2 | Welt Belval / `umgebungs-kuenstler` | Vergleichsbild | behoben (Feinstruktur je Fassadenart, saubere Erdgeschoss-Zone, src/world/fassaden_detail.ts; Prüfungen im Abschnitt Optik) |
| F-013 | 2026-12 | Prüfung | Blëtz-Blitzzeichnung wirkt wie aufgeklebte Sticker | S4 | P2 | Blëtz & Kampf / `figuren-kuenstler` | Bildschirmfoto + Prüfung | behoben (Zeichnung im Fell, pulsiert beim Laden) |
| F-014 | 2026-12 | Prüfung | Lëtzebuergesch-Texte mit Fehlern, Fakten teils unbelegt | S4 | P2 | Missionen & Geschichte / `autor-luxemburgisch` | Gegenlesen mit LOD | behoben, Bestätigung durch Muttersprachler offen |
| F-015 | 2026-12 | S20-FE-Simulator | Handy-Bildrate gegenüber Ende November gesunken (~40 statt ~57 FPS geschätzt): Autos in der Schattenkarte, 490 000 Gleis-Eckpunkte, 206 Gebäude-Schattenaufrufe | S3 | P1 | Technik / `leistungs-analyst` | Simulator vorher/nachher | behoben laut Simulator (52–60 FPS geschätzt), echte Messung auf dem Handy offen |
| F-016 | 2026-12 | Mensch | KI-Autos parken nicht | S4 | P2 | Lebendige Stadt / `ki-programmierer` | Prüfblock Einparken | behoben (src/vehicles/parking.ts: Ein- und Ausparken in Buchten und Garagen; dazu Vorfahrt-Verklemmung entschärft) |
