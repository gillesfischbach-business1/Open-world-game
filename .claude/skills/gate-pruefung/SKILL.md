---
name: gate-pruefung
description: "Meilenstein-Gate von „Lëtz Adventures“ prüfen (Vertical Slice, Alpha, Beta, Gold) – „Sind wir so weit?“, „Können wir veröffentlichen?“, „Wo stehen wir?“, vor einem Meilenstein oder nach einer großen Ausbau-Runde. Ergebnis: BESTANDEN / MIT AUFLAGEN / NICHT BESTANDEN / NICHT GEPRÜFT mit Belegen je Kriterium."
---

# Gate-Prüfung (Meilenstein-Review)

> Herkunft: angepasst aus den Skills `gate-check` und `milestone-review` von **Claude Code Game Studios**
> (© 2026 Donchitos, MIT-Lizenz). Stufen auf die AAA-Meilensteine dieses Spiels umgestellt, Unity-Teile entfernt.

Besitz: `produzent` bereitet vor, `studio-leitung` entscheidet. Kriterien: `.claude/docs/meilensteine.md`.

## 1. Welches Gate?
Aktuellen Stand aus `.claude/docs/meilensteine.md` lesen; ohne Angabe das nächste offene Gate nehmen und das im Bericht nennen.

## 2. Belege sammeln (nichts annehmen)
Für **jedes** Kriterium des Gates:
- Befehl/Prüfung bestimmen, die es belegt (Gesamttest-Zeile, Bildschirmfoto, Gerätemessung, Datei).
- Ausführen bzw. vorhandenen **frischen** Beleg suchen (`test-out/bericht.json` vom aktuellen Stand, Messseite-Ergebnisse).
- Status: **erfüllt** (mit Beleg-Pfad) · **nicht erfüllt** (was fehlt) · **nicht geprüft** (warum nicht, wer kann es prüfen).
Immer dabei: `npx tsc --noEmit`, `npm run build`, `npm test` (Ergebnis-Zeile `N/M bestanden`), offene S1/S2 in
`.claude/produktion/fehlerliste.md`, Lizenzen in `CREDITS.md`.

## 3. Fachurteile einholen (parallel, Skill `parallele-agenten`)
- `kreativ-direktion`: trifft es die Säulen? (Bildschirmfotos, Spieltest-Bericht)
- `kunst-direktion` / `audio-direktion`: Optik/Klang auf Zielqualität?
- `technik-direktion`: Code-Gesundheit, Architektur-Risiken.
- `qualitaet-leitung` mit `leistungs-analyst`: Tests, Budgets, Gerätematrix.
Jeder liefert: Urteil + Belege + Risiken. Was niemand prüfen konnte, bleibt **NICHT GEPRÜFT** – nie als erfüllt zählen.

## 4. Urteil
| Urteil | Wann |
|---|---|
| **BESTANDEN** | alle Kriterien erfüllt und belegt |
| **MIT AUFLAGEN** | nur kleine Lücken; Risiken benannt, Mensch nimmt sie ausdrücklich an |
| **NICHT BESTANDEN** | ein Pflicht-Kriterium nicht erfüllt (z. B. S1-Fehler offen, Budget gerissen) |
| **NICHT GEPRÜFT** | zu viele Kriterien ohne Beleg – erst Belege beschaffen |
Fehlende Belege **nicht** selbst herstellen, um das Gate zu bestehen: stattdessen benennen, wer/welcher Skill sie liefert.

## 5. Bericht
`.claude/produktion/gate-<JJJJ-MM-TT>-<gate>.md`:
```
# Gate <Name> – <Datum> – Urteil: <…>
Stand: Branch/Commit <…>
| Kriterium | Status | Beleg | Bemerkung |
Risiken / Auflagen:
Nächste Schritte (je mit Besitzer):
```
Dem Menschen in einfachem Deutsch: Urteil in einem Satz, die 3 wichtigsten Lücken, Empfehlung.

## 6. Nach dem Urteil
- BESTANDEN (oder MIT AUFLAGEN angenommen): Stand-Tabelle in `.claude/docs/meilensteine.md` fortschreiben.
- Sonst: Lücken als Einträge in `.claude/produktion/fehlerliste.md` (Skill `fehler-triage`), Gate später erneut prüfen.
