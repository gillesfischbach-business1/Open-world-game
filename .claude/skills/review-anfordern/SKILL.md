---
name: review-anfordern
description: Code-Review für „Lëtz Adventures“ anfordern – nach jeder größeren Aufgabe, nach einem Pod-Ergebnis und vor dem Zusammenführen nach main einen Prüf-Agenten mit genau zugeschnittenem Kontext auf den Diff ansetzen und die Befunde abarbeiten.
---

# Code-Review anfordern

> Herkunft: angepasst aus dem Skill `requesting-code-review` von **superpowers** (© 2025 Jesse Vincent, MIT-Lizenz,
> https://github.com/obra/superpowers); Prüfpunkte ergänzt um Regeln aus *Claude Code Game Studios* (© 2026 Donchitos, MIT).

**Kernsatz:** Früh und oft prüfen lassen – bevor sich Fehler fortpflanzen.

## Wann
- **Pflicht:** nach jedem Pod-Ergebnis, nach einer großen Funktion, vor dem Zusammenführen nach `main`.
- **Sinnvoll:** wenn man feststeckt, vor einem Umbau, nach einem kniffligen Fehler.

## So geht es
1. Bereich bestimmen:
   ```bash
   BASE=$(git merge-base main HEAD); HEAD_SHA=$(git rev-parse HEAD)
   git diff --stat $BASE $HEAD_SHA
   ```
2. Einen Prüf-Agenten starten (allgemeiner Agent oder die zuständige Leitung, z. B. `technik-direktion`), mit genau:
   - **Was gebaut wurde** (2–3 Sätze) und **was es tun soll** (Auftrag/Abnahmebedingungen),
   - `BASE` und `HEAD_SHA`, den Pfad des Worktrees,
   - der Prüfliste unten,
   - der Rückgabeform: *Stärken · Probleme (Kritisch / Wichtig / Klein) mit Datei:Zeile · Urteil (bereit / nicht bereit)*.
   Keinen Sitzungsverlauf mitgeben – der Prüfer soll das Ergebnis beurteilen, nicht den Weg.
3. Befunde abarbeiten (Skill `review-empfangen`): Kritisch sofort, Wichtig vor dem Weitermachen, Klein notieren.

## Prüfliste für dieses Projekt
- **Funktion:** erfüllt es den Auftrag? Grenzfälle (Handy, Stufe `low`, Nacht, Streaming `?stream`)?
- **Belege:** gibt es eine Prüfung in `tools/tests/e2e.mjs`/`node --test`, die ohne die Änderung scheitern würde? Bildschirmfotos angesehen?
- **Leistung:** neue Zeichenaufrufe, Eckpunkte, Punktlichter auf Handy, Arbeit pro Bild (Schleifen über alle Objekte), Download-Größe.
- **Babylon.js/Havok:** `Rays` statt `pickWithRay` im Spielablauf; feste Zeitschritte; Ressourcen werden entsorgt (`dispose`); keine doppelten Materialien.
- **Dateibesitz:** nur eigener Bereich geändert? `src/main.ts` nur kleine Einbindung? Keine Umformatierung fremden Codes?
- **Daten statt Zahlen im Code:** Spielwerte benannt und zentral.
- **Inhalte:** Lizenzen in `CREDITS.md`, keine Marken/Logos, Action comichaft.
- **Sprache:** Kommentare deutsch und knapp; Spieltexte Lëtzebuergesch + Deutsch.
- **Typen/Build:** `npx tsc --noEmit` und `npm run build` grün (Prüfer führt sie selbst aus).

## Regeln
Nie überspringen, weil es „einfach“ ist · Kritisches nie ignorieren · bei falschem Befund mit Begründung widersprechen (Code/Test zeigen).
