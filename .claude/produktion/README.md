# Produktion

Arbeitsablage des Studios (Besitz: `produzent`). Alles hier ist Text, klein und versioniert.

| Datei | Inhalt | Erzeugt von |
|---|---|---|
| `fehlerliste.md` | alle offenen und behobenen Fehler mit Schwere/Dringlichkeit | Skill `fehler-triage` |
| `gate-<JJJJ-MM-TT>-<gate>.md` | Gate-Berichte (Vertical Slice, Alpha, Beta, Gold) | Skill `gate-pruefung` |
| `spieltest-<JJJJ-MM-TT>.md` | Spieltest-Berichte | Skill `spieltest-bericht` |
| `schnelltest-<JJJJ-MM-TT>.md` | Ergebnis der Build-Prüfung, wenn sie nicht grün war | Skill `schnelltest` |
| `rueckblick-<JJJJ-MM-TT>.md` | kurzer Rückblick nach einer Runde | `produzent` |

Bildschirmfotos gehören nicht hierher (zu groß): sie bleiben in `test-out/` bzw. im Scratchpad; im Bericht steht der Pfad
und eine Beschreibung dessen, was zu sehen ist. Der Meilensteinplan liegt in `.claude/docs/meilensteine.md`.
