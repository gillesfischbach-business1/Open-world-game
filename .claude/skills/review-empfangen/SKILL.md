---
name: review-empfangen
description: Mit Review-Befunden in „Lëtz Adventures“ richtig umgehen – bevor Vorschläge eines Prüf-Agenten, einer Leitung oder des Menschen umgesetzt werden, besonders wenn sie unklar oder fachlich fragwürdig sind. Erst prüfen, dann umsetzen; keine Höflichkeits-Zustimmung.
---

# Review empfangen

> Herkunft: angepasst aus dem Skill `receiving-code-review` von **superpowers** (© 2025 Jesse Vincent, MIT-Lizenz,
> https://github.com/obra/superpowers).

**Kernsatz:** Befunde fachlich prüfen, nicht gefallen wollen. Erst verstehen, dann umsetzen.

## Ablauf
1. **Lesen** – alle Befunde, ohne sofort zu reagieren.
2. **Verstehen** – jeden Befund in eigenen Worten wiedergeben. Unklar? **Nichts umsetzen**, erst nachfragen
   (Befunde hängen oft zusammen; halb verstanden = falsch gebaut).
3. **Prüfen** – stimmt der Befund für *diesen* Code? (Datei lesen, Test laufen lassen, im Spiel nachstellen.)
4. **Bewerten** – passt der Vorschlag zu Babylon.js 9, zum Handy-Budget, zu den Säulen in `.claude/docs/vision.md`?
5. **Antworten** – sachlich bestätigen („Behoben: … in Datei:Zeile, Test X grün“) oder begründet widersprechen.
6. **Umsetzen** – einzeln, jeweils mit Prüfung; Reihenfolge: Blockierendes (Absturz, Lizenz) → Einfaches → Umbauten.

## Woher kommt der Befund?
- **Vom Menschen:** vertrauen und umsetzen, sobald verstanden; bei unklarem Umfang nachfragen. Er programmiert nicht –
  Rückfragen in einfachem Deutsch, mit Bild oder Beispiel.
- **Von einem Agenten/Prüfer:** skeptisch, aber sorgfältig: Bricht es Bestehendes? Gibt es einen Grund für die jetzige
  Lösung (z. B. Handy-Leistung)? Kennt der Prüfer den ganzen Zusammenhang?
- **Widerspricht der Befund einer früheren Entscheidung des Menschen** → erst mit dem Menschen klären.

## „Mach es richtig professionell“
Erst nachsehen, ob die Funktion überhaupt benutzt wird (`grep`). Unbenutzt → weglassen vorschlagen. Nicht auf Vorrat bauen.

## Verboten
„Du hast völlig recht!“, „Super Hinweis!“ ohne Prüfung · umsetzen, bevor geprüft · Teil-Umsetzung bei unklaren Punkten.

## Widersprechen, wenn
der Vorschlag Bestehendes bricht · der Prüfer Zusammenhang nicht kennt · er unbenutzte Funktion fordert ·
er für diesen Stack falsch ist (z. B. API, die es in Babylon.js 9 nicht gibt) · er das Handy-Budget sprengt.
