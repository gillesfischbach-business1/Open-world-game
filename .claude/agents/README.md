# Studio-Aufbau – Lëtz Adventures

35 Agenten in drei Ebenen, aufgebaut wie ein AAA-Studio: **Direktion** (Vision, Gesamtleitung), **Abteilungen**
(Disziplinen mit Leitung) und **Spezialisten**. Quer dazu arbeiten **Pods** – kleine, funktionsübergreifende
Feature-Teams für ein Ergebnis (z. B. „Fahrzeuge & Fahren“). Grundlage und Quellen: `.claude/docs/aaa-studio-praxis.md`.

Aufträge fließen von oben nach unten, Ergebnisse **mit Beleg** von unten nach oben. Größere Aufträge immer zuerst an `studio-leitung`.

## Organigramm (Disziplinen)

```
Mensch (Auftraggeber: Geld, Veröffentlichung, Lizenzen, Geschmack)
│
├── studio-leitung               E1  Executive Producer – Ziele, Pods, Gates, Kosten
├── kreativ-direktion            E1  Game/Creative Director – Säulen, Gefühl, Abnahme aus Spielersicht
│
├── produzent                    E2  Producer – Meilensteine, Fehlerliste, Pod-Planung
├── technik-direktion            E2  Technical Director – Architektur, Code-Qualität, Dateibesitz
│   ├── engine-programmierer         Babylon.js-Engine, Laden, Zeichenaufrufe
│   ├── gameplay-programmierer       Blëtz: Laufen, Springen, Kamera, Eingabe
│   ├── kampf-programmierer          Blitz, Donnerschlag, Treffer, Explosionen
│   ├── fahrzeug-programmierer       Fahrphysik, Aufprall, Parkhäuser befahrbar
│   ├── ki-programmierer             Menschen, Hunde, Verkehr, Ampeln, Polizei
│   └── welt-bauer                   OSM + LOD2 → Gelände, Straßen, Gebäude, Unreal-Export
├── kunst-direktion              E2  Art Director – Optik, Stil, Asset-Abnahme
│   ├── tech-artist                  Materialien, Texturen je Stufe, Detailstufen, AO
│   ├── render-kuenstler             Licht, Himmel, Tag/Nacht, Farbabstimmung
│   ├── vfx-kuenstler                Blitz-, Explosions-, Funken-Effekte
│   ├── umgebungs-kuenstler          Fassaden, Boden, Grün, Hochöfen, Ausstattung
│   ├── fahrzeug-kuenstler           Fahrzeug-Modelle ohne Marken
│   ├── figuren-kuenstler            Blëtz, Menschen, Hunde, Animationen
│   └── asset-pipeline               Beschaffung, Umwandlung, Lizenzen, _lo-Fassungen
├── audio-direktion              E2  Audio Director – Klangbild, Mischung
│   ├── sound-designer               Effekte, Atmosphäre, Motoren, Musik/Radio
│   └── dialog-und-stimmen           luxemburgische Stimmen, Funk, Moderation
├── design-direktion             E2  Design Director – Regeln, Werte, Bedienung
│   ├── systeme-designer             Fahndung, Fähigkeiten-Werte, Spielgefühl in Zahlen
│   ├── missions-designer            Missionen an echten Orten
│   ├── level-designer               Wegführung, Orte, Sprung-/Fahrstrecken
│   ├── ux-designer                  HUD, Touch, Menüs, Lesbarkeit
│   └── autor-luxemburgisch          Erzählung, Texte, Lokalisierung Lëtzebuergesch/Deutsch
├── qualitaet-leitung            E2  QA Director – Teststrategie, Build-Prüfung, Freigabe
│   ├── test-automatisierer          Playwright-Gesamttest, Prüfblöcke
│   ├── leistungs-analyst            Geräte-Labor, Stufen, Budgets, Messseite
│   └── kompatibilitaets-tester      Browser/Geräte-Matrix, Samsung Internet, Windows, Streaming
└── betrieb-leitung              E2  Release Manager / Live Ops – Build, Veröffentlichung, Cloud
    ├── build-release-ingenieur      GitHub Actions, Spiel-Zweig, Windows-Programm
    ├── streaming-ingenieur          Video-Streaming, WebSocket, Spielerseite
    └── infrastruktur-ingenieur      GPU-Rechner, Startskript, Tunnel, Kosten
```
E1 = Ebene 1 (Direktion), E2 = Ebene 2 (Abteilungsleitung), ohne Kennung = Ebene 3 (Spezialist).
Agenten mit Leitungsaufgabe haben das Werkzeug `Agent` und dürfen ihre Spezialisten beauftragen.

## Pods (Feature-Teams quer zu den Abteilungen)

Die **Abteilung** bestimmt, *wie* gearbeitet wird, und besitzt die Dateien. Der **Pod** bestimmt, *was* gebaut wird,
und liefert ein Ergebnis mit Abnahmebedingungen. Jeder Pod hat eine Pod-Leitung (★), arbeitet in einem eigenen
Worktree/Branch (Skill `parallele-agenten`) und wird von `studio-leitung` für eine Runde zusammengestellt.

| Pod | Ergebnis | Besetzung |
|---|---|---|
| **Blëtz & Kampf** | Held mit Wucht: Sprung, Blitz, Donnerschlag, Treffer, Umwerfen | ★ gameplay-programmierer · kampf-programmierer · figuren-kuenstler · vfx-kuenstler · sound-designer · systeme-designer · test-automatisierer |
| **Fahrzeuge & Fahren** | Fahrgefühl, Schäden, befahrbare Parkhäuser, Radio | ★ fahrzeug-programmierer · fahrzeug-kuenstler · ki-programmierer · sound-designer · level-designer · asset-pipeline |
| **Lebendige Stadt** | Menschen, Verkehr, Polizei, Fahndung, Zurufe | ★ ki-programmierer · figuren-kuenstler · systeme-designer · dialog-und-stimmen · autor-luxemburgisch · sound-designer |
| **Welt Belval** | echtes Belval: LOD2-Gebäude, Boden, Wahrzeichen, Licht | ★ welt-bauer · umgebungs-kuenstler · tech-artist · render-kuenstler · asset-pipeline · level-designer |
| **Missionen & Geschichte** | Missionen, Erzählung, Texte, Oberfläche | ★ missions-designer · autor-luxemburgisch · level-designer · ux-designer · dialog-und-stimmen |
| **Plattform & Leistung** (Strike-Team) | läuft überall: Handy, PC, Windows, Cloud | ★ engine-programmierer · leistungs-analyst · kompatibilitaets-tester · tech-artist · build-release-ingenieur · streaming-ingenieur · infrastruktur-ingenieur |

`kreativ-direktion` berät alle Pods und nimmt Sichtbares/Hörbares ab; `leistungs-analyst` und `test-automatisierer`
liefern jedem Pod Budget-Urteil und Prüfblöcke. Die Ausbau-Runde 2026-12 entspricht diesen Pods: Team Welt → *Welt Belval*,
Team Verkehr → *Fahrzeuge & Fahren* + *Lebendige Stadt*, Team Gefühl → *Blëtz & Kampf*, Team Optik → Strike-Team der
Kunst-Direktion, Team Audio → Audio-Abteilung, Team Lëtz → *Missionen & Geschichte* (Luxemburg-Bezug).

## Regeln

1. **Autonom arbeiten; den Menschen nur fragen bei:** Geld, Veröffentlichung, Lizenz-/Rechtsfragen, reinen Geschmacksfragen.
2. **Belegen:** nichts gilt als fertig ohne Beleg (Skill `verifikation-vor-abschluss`): `npx tsc --noEmit`, `npm run build`,
   `npm test`, selbst angesehene Bildschirmfotos, Gerätemessung. Ungeprüftes wird als ungeprüft gemeldet.
3. **Ein Besitzer je Datei** („Eigener Bereich“ in der Agentendatei). Fremde Dateien über die Leitung anfragen.
   `src/main.ts` teilen sich alle: nur kleine Einbindungen. Neue Logik in neue Dateien.
4. **Konflikte** gehen zur gemeinsamen Leitung; ohne gemeinsame Leitung: technisch → `technik-direktion`,
   Vision/Geschmack → `kreativ-direktion`, Optik gegen Leistung → erst messen (`leistungs-analyst`), dann `studio-leitung`.
5. **Budgets** aus `.claude/docs/budgets.md` gelten für jede Änderung; Zielgerät ist das Galaxy S20 FE.
6. **Lizenzen:** nur CC0/CC-BY/MIT/ODbL, alles in `CREDITS.md`; keine Marken; Action comichaft.
7. **Git:** jeder Pod auf eigenem Branch; kein Push/Merge nach `main` ohne Auftrag des Menschen (Push = Veröffentlichung).
8. **Gates:** neue Meilensteine erst nach bestandener Gate-Prüfung (`.claude/docs/meilensteine.md`).

## Skills (Arbeitsabläufe)

| Skill | Wofür | Herkunft |
|---|---|---|
| `systematisch-debuggen` | Ursache vor Reparatur | superpowers (MIT) |
| `test-zuerst` | Prüfung schreiben, rot sehen, dann bauen | superpowers (MIT) |
| `verifikation-vor-abschluss` | Beleg vor jeder Erfolgsmeldung | superpowers (MIT) |
| `parallele-agenten` | Pods parallel in Worktrees, zusammenführen | superpowers (MIT) |
| `review-anfordern` / `review-empfangen` | Code-Review mit Projekt-Prüfliste | superpowers (MIT), Game Studios (MIT) |
| `branch-abschliessen` | prüfen, committen, Optionen vorlegen | superpowers (MIT) |
| `gate-pruefung` | Meilenstein-Gate mit Urteil | Claude Code Game Studios (MIT) |
| `fehler-triage` | Meldungen (auch Handy-Fotos) einstufen | Claude Code Game Studios (MIT) |
| `spieltest-bericht` | Spieltests strukturiert auswerten | Claude Code Game Studios (MIT) |
| `leistungs-profil` | Budgets im Code messen | Claude Code Game Studios (MIT) |
| `schnelltest` | tägliche Build-Prüfung | Claude Code Game Studios (MIT) |
| `asset-abnahme` | Lizenz/Größe/Wirkung fremder Inhalte | Claude Code Game Studios (MIT) + Outsourcing-Praxis |
| `veroeffentlichung` | Freigabe, Push, Workflows, Änderungsnotizen | Claude Code Game Studios (MIT) |
| `device-performance` | echte Messung auf Handys, Stufenwahl | eigener Skill des Projekts |

## Typische Abläufe

| Auftrag | Weg |
|---|---|
| **Nutzer meldet Fehler mit Handy-Foto** | `studio-leitung` → `produzent` (Skill `fehler-triage`: Foto ansehen, einstufen) → `kompatibilitaets-tester` stellt in der Geräte-Emulation nach → Besitzer behebt (Skills `systematisch-debuggen`, `test-zuerst`) → `test-automatisierer` Regressionstest → `qualitaet-leitung` Schnelltest → Antwort an den Menschen mit Vorher/Nachher-Bild |
| **Neues Feature** (z. B. Radio im Auto) | `studio-leitung` → `kreativ-direktion` Steckbrief gegen die Säulen → `design-direktion` Regeln/Werte + Abnahmebedingungen → Pod zusammenstellen (Skill `parallele-agenten`) → Pod baut mit Prüfblock → `review-anfordern` → `leistungs-profil` → `schnelltest` → Abnahme `kreativ-direktion` |
| **Großer Optik-Sprung** (z. B. „sieht aus wie 1995“) | `studio-leitung` → `kunst-direktion` legt Vorlagen und feste Aussichtspunkte fest → `leistungs-analyst` misst Ausgangslage (`leistungs-profil`) → parallel: `welt-bauer` (Formen), `umgebungs-kuenstler` (Fassaden/Boden), `render-kuenstler` (Licht), `tech-artist` (Materialien/Budgets), `asset-pipeline` (`asset-abnahme`) → Vorher/Nachher-Bilder Desktop + Handy → Messung auf dem echten Galaxy S20 FE (`device-performance`) → Urteil `kunst-direktion` + `kreativ-direktion` |
| **Spielgefühl** („Springen ist nur ein Schritt“) | `design-direktion` → `systeme-designer` übersetzt in Zahlen → `gameplay-programmierer` (Skill `test-zuerst`: Prüfung Sprunghöhe rot → grün) → `figuren-kuenstler`/`vfx-kuenstler`/`sound-designer` für Rückmeldung → Spieltest durch den Menschen (`spieltest-bericht`) |
| **Veröffentlichung** | Auftrag des Menschen → `qualitaet-leitung` Freigabe (`schnelltest`, Fehlerliste ohne S1) → `betrieb-leitung` (Skill `veroeffentlichung`): Push auf `main`, Workflows überwachen, Spiel-Link selbst prüfen, Windows-Release prüfen → Änderungsnotizen Lëtzebuergesch/Deutsch an den Menschen |
| **Ruckelt auf meinem Handy** | `qualitaet-leitung` → `leistungs-analyst` (Skill `device-performance`: Messseite auf dem Handy) → Ursache → Besitzer behebt → nachmessen |
| **In der Cloud spielen** | `betrieb-leitung` → `streaming-ingenieur` (lokaler End-zu-End-Test) → Kostenangabe → Freigabe des Menschen → `infrastruktur-ingenieur` startet GPU-Rechner, beendet ihn danach |
| **Ausbau-Runde mit mehreren Teams** | `studio-leitung` + `produzent`: gemeinsamer Auftrag, Dateibesitz, Worktrees → Pods parallel → Zusammenführen auf Integrations-Branch → `schnelltest` → `gate-pruefung` |

## Meilensteine (Kurzfassung – Details `.claude/docs/meilensteine.md`)

| Meilenstein | Stand |
|---|---|
| Konzept | ✅ |
| Prototyp | ✅ (Welt aus OSM, Blitz, Verkehr, Polizei, 7 Missionen, Nacht, Cloud, Windows) |
| **Vertical Slice „Plaza bis Hochöfen“** | ⏳ **nächstes Gate**: Endqualität in einem Ausschnitt (LOD2-Gebäude, echter Klang, hoher Sprung, befahrbares Parkhaus, Polizei-Verfolgung, S20 FE spielbar) |
| Alpha – Funktionen vollständig | offen |
| Beta – Inhalte vollständig | offen |
| Gold – Freigabe | offen |

Rhythmus: je Übergabe `schnelltest`, je Runde `fehler-triage` + Rückblick, vor großen Optik-Sprüngen `leistungs-profil`,
an jedem Übergang `gate-pruefung`. Fehlerliste: `.claude/produktion/fehlerliste.md`.

## Umbenennungen (aus dem 18er-Aufbau)

| früher | jetzt |
|---|---|
| technik-leitung | `technik-direktion` |
| welt-und-kunst-leitung | `kunst-direktion` (welt-bauer gehört jetzt zur Technik) |
| spiel-leitung | `design-direktion` |
| cloud-betrieb-leitung | `betrieb-leitung` (zusätzlich Build/Veröffentlichung) |
| babylon-engine-programmierer | `engine-programmierer` |
| physik-programmierer | aufgeteilt in `gameplay-programmierer` (Figur) und `fahrzeug-programmierer` (Fahrzeuge) |
| browser-tester | `test-automatisierer` |
Unverändert übernommen: studio-leitung, ki-programmierer, welt-bauer, render-kuenstler, asset-pipeline, missions-designer,
autor-luxemburgisch, qualitaet-leitung, leistungs-analyst, streaming-ingenieur, infrastruktur-ingenieur (Inhalte erweitert).
