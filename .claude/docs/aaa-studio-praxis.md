# Wie AAA-Studios arbeiten – und was davon hier übernommen ist

Kurze Zusammenfassung der Recherche (Dezember 2026) als Grundlage für den Studio-Aufbau in `.claude/agents/`.
Titel und Zuschnitt unterscheiden sich von Studio zu Studio; die Quellen beschreiben gängige Muster, keine Norm.

## 1. Leitungsebene
- **Executive Producer / Studio-Chef:** Geschäft, Budget, Termine; darf ein Projekt verschieben, nachbessern lassen
  oder stoppen, wenn die Qualität nicht reicht. → hier `studio-leitung`.
- **Creative Director / Game Director:** trifft die übergeordneten Entscheidungen, wie das Spiel sich spielt, aussieht
  und klingt. → `kreativ-direktion`.
- **Technical Director, Art Director, Audio Director, Design Director:** führen je eine Disziplin; Leads übersetzen die
  Vision in Aufgaben für ihre Teams. → `technik-direktion`, `kunst-direktion`, `audio-direktion`, `design-direktion`.
- **Producer:** Tagesgeschäft, Planung, Abhängigkeiten. → `produzent`.

## 2. Matrix: Disziplinen × Feature-Teams („Pods“)
Große Teams teilen sich in kleine, funktionsübergreifende Gruppen mit eigener Leitung (Pods, Feature-Teams,
Strike-Teams). Die Disziplin (Abteilung) bestimmt **wie** gearbeitet wird und besitzt die Dateien; der Pod bestimmt
**was** gebaut wird und liefert ein Ergebnis. Integrations- oder Feinschliff-Teams sorgen dafür, dass am Ende alles
wie aus einem Guss wirkt. Risiko: Pods ohne Entscheidungsrecht fühlen sich nicht verantwortlich – deshalb hat hier jeder
Pod eine Pod-Leitung mit Entscheidungsrecht im eigenen Ergebnis.

## 3. Meilensteine und Gates
Konzept → Prototyp → Vertical Slice (kleiner Ausschnitt in Endqualität) → Alpha (Funktionen vollständig) →
Beta (Inhalte vollständig, Stabilisierung) → Gold (freigegebene Fassung). An jedem Übergang eine Freigabe-Prüfung.
Häufigste Verspätungen: Alpha→Beta und Beta→Gold, meist weil frühere Gates offen geblieben sind.
→ `.claude/docs/meilensteine.md`, Skill `gate-pruefung`.

## 4. Qualitätssicherung
- **Tägliche Build-Prüfung (Smoke-Test):** ein kurzer Satz Prüfungen entscheidet, ob ein Stand überhaupt testbar ist.
  → Skill `schnelltest`.
- **Bug-Triage:** Schwere (wie schlimm für Spieler) und Dringlichkeit (wie schnell beheben) getrennt bewerten;
  QA empfiehlt, die Produktion entscheidet; regelmäßige Triage-Runden. → Skill `fehler-triage`.
- **Playtests:** strukturierte Berichte (erste Eindrücke, Schmerzpunkte, Verwirrung, Freude). → Skill `spieltest-bericht`.
- **Leistungsbudgets je Plattform** (Bildzeit, Zeichenaufrufe, Speicher, Download). → `.claude/docs/budgets.md`,
  Skills `leistungs-profil`, `device-performance`.

## 5. Outsourcing und Asset-Abnahme
Abnahmekriterien schon in den Auftrag schreiben (Format, Auflösung, Eckpunkte, Stil); erst ein Probestück, dann
Menge; jede Lieferung im Spiel auf dem Zielgerät prüfen, erst dann gilt sie als fertig; festhalten, wer abgenommen hat.
→ Skill `asset-abnahme`, Agent `asset-pipeline`.

## Quellen
- Stanford eCorner, „Lessons Learned in Game Development“ (Pods bei EA): https://stvp.stanford.edu/videos/lessons-learned-game-development-2
- Clinton Keith, *Agile Game Development* (Feature-Teams, Integrationsteams), InformIT: https://www.informit.com/articles/article.aspx?p=3089305&seqNum=7
- Game Developer, Rollen und Studio-Führung: https://www.gamedeveloper.com/production/7-characteristics-of-a-successful-game-studio-2
- UMBC, „Development Roles“: https://userpages.cs.umbc.edu/olano/class/493-25-2/roles.md.html
- Berklee, Audio Director: https://online.berklee.edu/career-roles-in-music/audio-director
- Unity Learn, „The Stages of Game Development“: https://learn.unity.com/tutorial/the-stages-of-game-development
- Filament Games, Alpha/Beta/Gold: https://www.filamentgames.com/blog/alpha-beta-gold-commitment-high-quality-game-development
- *Modern Game Testing* (Packt), Severity vs. Priority: https://subscription.packtpub.com/book/game-development/9781803244402/10/ch10lvl1sec49/severity-versus-priority
- HacknPlan, „The bug triage process“: https://hacknplan.com/blog/the-bug-triage-process
- UT Austin CS354P, Smoke-Tests: https://cs.utexas.edu/~theshark/courses/cs354p/lectures/cs354p-23.pdf
- RocketBrush, Outsourcing von Spielgrafik: https://rocketbrush.com/blog/how-to-outsource-game-art-a-comprehensive-guide
- Lemonsky, Outsourcing-Pipeline: https://www.lemonskystudios.com/insights/game-art-outsourcing-pipeline
- Vorlagen-Repos: Claude Code Game Studios (MIT, Donchitos), superpowers (MIT, Jesse Vincent) – siehe `CREDITS.md`.
