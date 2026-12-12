---
name: verifikation-vor-abschluss
description: Belege vor jeder Erfolgsmeldung in „Lëtz Adventures“ – bevor gesagt wird „fertig“, „behoben“, „Tests grün“, „sieht gut aus“, vor jedem Commit, jeder Übergabe an die Leitung und jedem Bericht an den Menschen. Erst den Prüfbefehl frisch ausführen und lesen, dann behaupten.
---

# Verifikation vor Abschluss

> Herkunft: angepasst aus dem Skill `verification-before-completion` von **superpowers** (© 2025 Jesse Vincent,
> MIT-Lizenz, https://github.com/obra/superpowers).

**Eisernes Gesetz: Keine Erfolgsmeldung ohne frischen Beleg.** Was in dieser Nachricht nicht geprüft wurde, gilt als ungeprüft.

## Das Tor (vor jeder Aussage über den Zustand)
1. **Welcher Befehl beweist die Aussage?**
2. **Ausführen** – vollständig und frisch.
3. **Lesen** – ganze Ausgabe, Exit-Code, Zahl der Fehler.
4. **Stimmt es?** Nein → den echten Zustand mit Beleg melden. Ja → Aussage **mit** Beleg machen.

## Was hier als Beleg zählt
| Aussage | Beleg | Reicht nicht |
|---|---|---|
| „Typen stimmen“ | `npx tsc --noEmit` ohne Ausgabe, Exit 0 | „Editor zeigt nichts“ |
| „Build geht“ | `npm run build` Exit 0 | Typprüfung allein |
| „Tests grün“ | `npm test` – Ergebnis-Zeile zitiert, 0 ❌ | früherer Lauf, Teil-Lauf |
| „Fehler behoben“ | ursprüngliches Symptom nachgestellt und weg + Regressionstest (rot → grün) | „Code geändert“ |
| „Sieht besser aus“ | Bildschirmfoto vorher/nachher **mit dem Read-Werkzeug angesehen** und beschrieben | „Foto erzeugt“ |
| „Läuft auf dem Handy“ | Messung auf dem echten Gerät (Skill `device-performance`) | Emulation, Bildrate im Container |
| „Handy-Budget hält“ | Gesamttest-Zeile „Eckpunkte im Bild < 1,5 Mio.“ grün | Schätzung |
| „Klingt gut“ | **nicht prüfbar hier** – ausdrücklich so melden, Mensch um Anhören bitten | Annahme |
| „Agent hat es erledigt“ | `git diff` selbst gelesen, Prüfbefehle selbst laufen lassen | Bericht des Agenten |
| „Auftrag erfüllt“ | Auftrag Punkt für Punkt abgehakt, Lücken benannt | „Tests grün“ |

## Warnsignale – Stopp
„sollte“, „müsste“, „scheint“ · Freude vor dem Beleg („Perfekt!“, „Fertig!“) · Commit ohne Lauf · Vertrauen in
Agenten-Berichte · „nur dieses eine Mal“ · Müdigkeit.

## Bericht-Form
```
Geändert: <Dateien>
Geprüft:  npx tsc --noEmit → ok · npm run build → ok · npm test → "<Ergebnis-Zeile>"
Bilder:   test-out/<datei>.png – <was zu sehen ist>
Ungeprüft: <z. B. Klang, echte Bildrate auf Galaxy S20 FE>
Offen:    <Risiken>
```
