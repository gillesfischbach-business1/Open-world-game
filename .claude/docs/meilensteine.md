# Meilensteine und Gates

Besitz: `produzent` (Plan), Entscheidung am Gate: `studio-leitung` (Skill `gate-pruefung`).
Vorbild: der übliche AAA-Ablauf Konzept → Vorproduktion/Vertical Slice → Produktion → Alpha → Beta → Gold → Live.
An jedem Übergang steht ein **Gate** (Greenlight-Prüfung): Weiter geht es erst, wenn die Kriterien belegt sind.
Urteile: **BESTANDEN** · **MIT AUFLAGEN** (Risiken benannt, Mensch nimmt sie an) · **NICHT BESTANDEN** · **NICHT GEPRÜFT** (Belege fehlen).

## Begriffe
| Meilenstein | Bedeutung |
|---|---|
| **Konzept** | Idee, Säulen, Zielgruppe, Plattformen stehen. |
| **Prototyp** | Kernmechaniken spielbar, egal wie es aussieht. |
| **Vertical Slice** | Ein kleiner Ausschnitt des Spiels in **Endqualität**: Beweis, dass Optik, Klang, Gefühl und Leistung zusammen erreichbar sind. |
| **Alpha** | **Funktionen vollständig**: alle Systeme da, Inhalte dürfen noch fehlen. Alpha ohne alle Systeme ist nur ein verspäteter Vertical Slice. |
| **Beta** | **Inhalte vollständig**, nur noch Stabilität, Leistung, Feinschliff. Beta mit neuen Funktionen ist eine verspätete Alpha. |
| **Gold** | Freigabe-Kandidat: keine S1/S2-Fehler, Budgets auf der Gerätematrix gemessen, Lizenzen vollständig. |
| **Live** | Veröffentlicht; Updates, Fehlerbehebungen, neue Inhalte in kleinen Schritten. |

## Stand (Dezember 2026, Version 4.0.0)

| Meilenstein | Stand |
|---|---|
| Konzept | ✅ erreicht (Belval, Blëtz, Luxemburgisch, läuft überall) |
| Prototyp | ✅ erreicht – Welt aus OSM, Laufen, Blitz, Verkehr, Polizei, 7 Missionen, Nacht, Cloud-Streaming, Windows-Programm |
| **Vertical Slice** | ⏳ **aktuelles Ziel** – Breite ist da, Qualität nicht: Nutzer-Kritik „Optik wie 1995“, „Sound synthetisch“, „Springen wie ein Schritt“, Parkhäuser nicht befahrbar |
| Alpha | offen |
| Beta | offen |
| Gold | offen |

Das Spiel hat also die **Breite einer Alpha, aber noch nicht die Qualität eines Vertical Slice**. Deshalb gilt: erst Qualität in einem Ausschnitt beweisen, dann in die Breite.

## Gate 1 – Vertical Slice „Belval Plaza bis Hochöfen“
Ausschnitt: Belval Plaza, Hochöfen, ein befahrbares Parkhaus, die Straßen dazwischen.

| Kriterium | Beleg |
|---|---|
| Gebäude im Ausschnitt aus LOD2-Daten mit echten Dachformen und passenden Fassaden | Bildschirmfotos an festen Punkten + Vergleich mit Vorlagen, Urteil `kunst-direktion` |
| Boden, Straßen, Ausstattung ohne „Kisten-“ und „Sand-Look“ | Bildschirmfotos Tag/Nacht, Desktop/Handy |
| Blëtz: hoher Sprung, Landung, Blitz und Donnerschlag mit Bild, Ton, Kamera | Prüfblock in `tools/tests/e2e.mjs` (Sprunghöhe), Bildfolge |
| Fahren: Parkhaus befahrbar (Rampe hoch, Ebene erreicht) | Prüfblock in `tools/tests/e2e.mjs` |
| Klang: echte Aufnahmen für Blitz, Schritte, Motor, Sirene, Stadt | Audio-Prüfung im Test + Lizenzen in `CREDITS.md`; Anhören durch den Menschen |
| Polizei-Verfolgung im Ausschnitt spielbar | Prüfblock + Spieltest-Bericht |
| UI ohne Fehler (z. B. kein „Ausstiegen“-Knopf mit Splittern) | Handy-Emulation + Bildschirmfoto |
| Galaxy S20 FE: Eckpunkte < 1,5 Mio., Urteil mindestens „spielbar“ | `npm test` + Messseite auf dem echten Handy |
| `npx tsc --noEmit`, `npm run build`, `npm test` grün | Ergebnis-Zeile |

## Gate 2 – Alpha (Funktionen vollständig)
- Alle Systeme vorhanden: Fähigkeiten-Satz von Blëtz, Fahrzeugklassen inkl. Polizei, alle Parkhäuser, Fahndung 1–5 Sterne, Missionen-System, Radio, Stimmen, Speichern.
- Jedes System hat mindestens eine automatische Prüfung im Gesamttest.
- Keine S1-Fehler offen; S2-Fehler mit Plan.
- Windows-Programm und Streaming laufen mit dem Alpha-Stand.

## Gate 3 – Beta (Inhalte vollständig)
- Ganz Belval in Vertical-Slice-Qualität; alle Missionen und Texte (Lëtzebuergesch + Deutsch) fertig.
- Inhalts-Stopp: keine neuen Funktionen mehr, nur Fehler, Leistung, Feinschliff.
- Gerätematrix gemessen (mindestens Galaxy S20 FE, ein iPhone, ein schwacher Laptop, ein PC).
- Spieltests mit Bericht (Skill `spieltest-bericht`), Erkenntnisse eingearbeitet.

## Gate 4 – Gold (Freigabe)
- Keine S1/S2-Fehler; S3 bewusst angenommen.
- Budgets auf der ganzen Gerätematrix eingehalten (echte Messung).
- `CREDITS.md` vollständig, alle Lizenzen erlaubt; keine Marken/Logos.
- Veröffentlichung nach Skill `veroeffentlichung`, mit Auftrag des Menschen.

## Rhythmus zwischen den Gates
- **Täglich / je Übergabe:** Schnelltest (Skill `schnelltest`) – Build, Typprüfung, Gesamttest.
- **Je Runde:** Fehler-Triage (Skill `fehler-triage`), Rückblick in `.claude/produktion/`.
- **Vor großen Optik-Sprüngen:** Leistungsprofil (Skill `leistungs-profil`) und Messung auf dem echten Handy.
