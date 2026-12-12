---
name: schnelltest
description: "Tägliche Build-Prüfung (Smoke-Test) für „Lëtz Adventures“ – vor jeder Übergabe, jedem Zusammenführen und jeder Veröffentlichung prüfen, ob der Stand überhaupt testbar ist: Typprüfung, Build, Gesamttest, Handy-Budget, Bildschirmfotos ansehen. Ein roter Schnelltest heißt: nicht weitergeben."
---

# Schnelltest (tägliche Build-Prüfung)

> Herkunft: angepasst aus dem Skill `smoke-check` von **Claude Code Game Studios** (© 2026 Donchitos, MIT-Lizenz).

**Regel:** Ein Stand, der den Schnelltest nicht besteht, geht nicht an QA, nicht zum Zusammenführen und nicht zum Menschen.

## 1. Automatische Prüfungen (in dieser Reihenfolge, jede muss grün sein)
```bash
npx tsc --noEmit                         # Typen
npm run build                            # Build nach dist/
npm test                                 # Stufenwahl (node --test) + Gesamttest (Playwright, SwiftShader, ~10–15 min)
```
- Playwright ist vorinstalliert – **niemals** `playwright install`. Der Test startet einen eigenen Server auf freiem Port (parallel sicher).
- Ergebnis: letzte Zeile `N/M bestanden`, Bericht `test-out/bericht.json`, Bilder in `test-out/`.
- Langer Lauf → im Hintergrund starten und das Ende abwarten; nicht abbrechen und „wird schon grün“ melden.

## 2. Bilder ansehen (Pflicht, nicht nur erzeugen)
Mit dem Read-Werkzeug mindestens öffnen: `test-out/tag_desktop.png`, `test-out/nacht.png`, `test-out/handy.png`
(+ Bilder der eigenen Prüfblöcke). Je Bild ein Satz: Was ist zu sehen? Fehlt etwas, ist etwas schwarz, verzerrt, verdeckt?

## 3. Kritische Pfade (Kurzliste)
| Pfad | geprüft durch |
|---|---|
| Spiel lädt ohne Konsolenfehler (Desktop + Handy) | Gesamttest |
| Welt vollständig, Viertel verteilt | Gesamttest |
| Blëtz bewegt sich (Tastatur + Touch) | Gesamttest |
| Verkehr fährt, Ampeln schalten, Nachtlicht | Gesamttest |
| Handy: WebGL2, Stufe low/mid, Eckpunkte < 1,5 Mio. | Gesamttest |
| neue Funktion der Runde | eigener Prüfblock des Pods |
| Streaming (nur wenn `server/` oder `src/core/remote.ts` geändert) | End-zu-End-Test laut `streaming-ingenieur` |
| Windows-Programm (nur wenn `desktop/` geändert) | Workflow `windows.yml` nach dem Hochladen |
Was nicht automatisch geprüft wurde, steht als **NICHT GEPRÜFT** im Ergebnis – nie stillschweigend als bestanden.

## 4. Ergebnis
| Urteil | Bedeutung |
|---|---|
| **BESTANDEN** | alles grün, Bilder angesehen |
| **BESTANDEN MIT HINWEISEN** | grün, aber Hinweise (z. B. Bildschirmfoto übersprungen, Budget knapp) |
| **NICHT BESTANDEN** | eine Prüfung rot → Fehler an den Besitzer (Skill `fehler-triage`), nichts weitergeben |
| **NICHT GEPRÜFT** | Lauf nicht beendet oder Umgebung defekt |
Nicht grün → kurzen Bericht `.claude/produktion/schnelltest-<JJJJ-MM-TT>.md` (Ergebnis-Zeile, rote Prüfungen, Vermutung,
Besitzer). Grün → Ergebnis-Zeile im Übergabebericht zitieren genügt.

## 5. Nie
Fehler selbst „wegtesten“ (Prüfung abschwächen, überspringen, Wartezeit hochdrehen) · Sekunden statt Bilder abwarten ·
Bildraten aus dem Container berichten.
