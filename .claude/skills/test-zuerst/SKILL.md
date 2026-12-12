---
name: test-zuerst
description: Test zuerst (TDD) für „Lëtz Adventures“ – vor jeder neuen Funktion, Fehlerbehebung oder Verhaltensänderung zuerst eine Prüfung schreiben (Playwright-Block in tools/tests/e2e.mjs oder node --test), sie scheitern sehen, dann minimal bauen. Verwenden bei neuen Spielmechaniken, Bugfixes, Spielwert-Änderungen.
---

# Test zuerst

> Herkunft: angepasst aus dem Skill `test-driven-development` von **superpowers** (© 2025 Jesse Vincent, MIT-Lizenz,
> https://github.com/obra/superpowers). Übertragen auf ein Browserspiel ohne Grafikkarte.

**Kernsatz:** Wer die Prüfung nicht scheitern sah, weiß nicht, ob sie das Richtige prüft.

## Wo Prüfungen hier leben
| Art | Ort | Läuft mit |
|---|---|---|
| Logik ohne Browser (Stufenwahl, Formeln, Datenumwandlung) | `tools/devicetest/tiers.test.mjs` oder neue `*.test.mjs` daneben | `node --test …` (Teil von `npm test`) |
| Verhalten im Spiel (Sprung, Fahren, KI, Missionen, UI) | eigener, klar markierter Block in `tools/tests/e2e.mjs` | `npm run build && node tools/tests/e2e.mjs` |
| schnelle Einzelprüfung beim Entwickeln | Playwright-Skript im Scratchpad | `node <skript>` |

Spielzustand liest man über `window.__letz` (player, scene, traffic, people, missions, perf …).
**Nach Bildern warten, nicht nach Sekunden** (CI schafft nur ~3 Bilder/s ohne Grafikkarte) – z. B. Bildzähler der Szene abwarten.
Bildraten sind ohne Grafikkarte bedeutungslos und werden nie geprüft.

## Rot – Grün – Aufräumen
1. **Rot:** eine kleine Prüfung für **ein** Verhalten, klarer Name, echte Spielwerte statt Attrappen.
   Beispiel: „Sprung: Blëtz erreicht ≥ 1,8 m Scheitelhöhe“ – Position vor dem Sprung merken, Sprungtaste, höchsten
   `player.position.y` über N Bilder messen.
2. **Rot prüfen (Pflicht):** laufen lassen, sie muss **aus dem erwarteten Grund** scheitern (nicht wegen Tippfehler oder Zeitüberschreitung).
3. **Grün:** minimaler Code, bis sie besteht. Keine Extras.
4. **Grün prüfen:** Prüfung grün, alle anderen weiter grün, keine neuen Konsolenfehler.
5. **Aufräumen:** Namen, Doppelungen – Prüfung bleibt grün.

## Regeln
- Werte, die das Spielgefühl bestimmen, stehen als benannte Werte im Code und werden im Test gegen die Design-Vorgabe geprüft.
- Tests nie abschwächen oder überspringen, um grün zu werden. Wackelt ein Test, ist das ein Fehler (Skill `systematisch-debuggen`).
- Ausnahmen (nur mit kurzer Begründung im Bericht): reine Optik – dort ersetzt ein **selbst angesehenes Bildschirmfoto
  vorher/nachher** den Test; Wegwerf-Prototypen; reine Daten-/Lizenzdateien.

## Warnsignale
Code vor Test geschrieben · Test bestand sofort · „Ich teste später“ · „Ist doch offensichtlich“ · Test prüft eine Attrappe statt das Spiel.
Dann: Code beiseitelegen, Test schreiben, rot sehen, neu bauen.

## Regressionstest für Fehler
Bei jedem behobenen Fehler: Prüfung schreiben → mit Behebung grün → Behebung kurz zurücknehmen → **muss rot werden** →
Behebung wieder rein → grün. Erst dann ist die Prüfung ein Beleg.
