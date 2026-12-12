---
name: systematisch-debuggen
description: Fehler in „Lëtz Adventures“ systematisch finden, bevor etwas repariert wird – bei jedem Fehler, Testausfall, Konsolenfehler, falscher Darstellung, Ruckeln oder unerwartetem Verhalten (auch „geht nicht mehr“, „sieht komisch aus“, Handy-Foto mit Fehler). Erst Ursache belegen, dann genau eine Änderung, dann nachprüfen.
---

# Systematisch debuggen

> Herkunft: angepasst aus dem Skill `systematic-debugging` von **superpowers** (© 2025 Jesse Vincent, MIT-Lizenz,
> https://github.com/obra/superpowers). Übersetzt und auf Babylon.js/Playwright/Handys zugeschnitten.

**Eisernes Gesetz: Keine Reparatur ohne belegte Ursache.** Symptom-Flicken ist Scheitern.
Gerade unter Zeitdruck („schnell mal eben“) ist der systematische Weg der schnellere.

## Phase 1 – Ursache finden (vor jeder Änderung)
1. **Fehlermeldung ganz lesen:** Konsole (`page.on('console')`, `pageerror`), Stapelspur, Zeilennummer, Babylon-Warnungen.
   Bekannte harmlose Meldungen ohne Grafikkarte: „GL Driver Message“, „GPU stall“, SwiftShader-Hinweise (siehe `IGNORE` in `tools/tests/e2e.mjs`).
2. **Nachstellen:** genaue Schritte, URL-Parameter (`?q=low|mid|high|ultra`, `?webgl`, `h=` Uhrzeit, `?debug`), Gerät.
   Handy-Foto des Menschen → Geräte-Emulation (`tools/devicetest/run.mjs`) mit passendem Profil.
   Nicht nachstellbar → mehr Daten sammeln (Skill `device-performance`, Messseite / `?diag`), nicht raten.
3. **Letzte Änderungen prüfen:** `git log --oneline -15`, `git diff main...HEAD -- <bereich>`; bei Verdacht `git bisect`.
4. **An Systemgrenzen messen**, wenn mehrere Teile beteiligt sind (Daten → Weltaufbau → Szene → Bild;
   Spiel → Encoder → Server → Spielerseite): an jeder Grenze ausgeben, was hinein- und herausgeht, **einmal** laufen lassen,
   dann weiß man, wo es bricht. Zustand über `window.__letz` (scene, player, world, people, traffic, perf …) auslesen.
5. **Datenfluss rückwärts verfolgen:** Wo entsteht der falsche Wert? Wer ruft mit ihm auf? An der Quelle beheben.

## Phase 2 – Muster vergleichen
- Ähnliche Stelle suchen, die funktioniert (anderes Fahrzeug, andere Stufe, Desktop statt Handy). Jeden Unterschied auflisten.
- Babylon.js-API in den Typdefinitionen (`node_modules/@babylonjs/core/**/*.d.ts`) nachlesen, nicht aus dem Gedächtnis.
- Typische Fallen hier: Thin-Instances mit geteilter Geometrie, Stufe `low` schaltet Effekte ab, Havok-Körper ohne
  festen Zeitschritt, `pickWithRay` statt `Rays`, Ton startet erst nach Berührung.

## Phase 3 – Eine Hypothese, kleinster Test
- Schriftlich: „Ich glaube, X ist die Ursache, weil Y.“
- Kleinste Änderung, **eine Variable**. Bestätigt → Phase 4. Widerlegt → neue Hypothese, nichts obendrauf stapeln.
- „Ich verstehe X nicht“ ist eine gültige Aussage – dann weiter forschen oder fragen.

## Phase 4 – Beheben
1. **Erst eine scheiternde Prüfung** (Skill `test-zuerst`): Prüfblock in `tools/tests/e2e.mjs` oder kleines Playwright-Skript im Scratchpad.
2. **Eine** Behebung an der Ursache, keine „wenn ich schon dabei bin“-Umbauten.
3. **Nachprüfen** (Skill `verifikation-vor-abschluss`): Prüfung grün, `npx tsc --noEmit`, `npm run build`, `npm test` ohne neue Fehler.
4. **Drei Versuche gescheitert?** Stopp. Das ist kein Pech, sondern ein Architekturproblem: mit `technik-direktion`
   (bzw. dem Menschen) über den Ansatz sprechen, bevor Versuch 4 kommt.

## Warnsignale – zurück zu Phase 1
„Schnell flicken, später untersuchen“ · „Mal X ändern und schauen“ · mehrere Änderungen auf einmal · „Test später“ ·
„Ist bestimmt X“ · Lösungen aufzählen, bevor der Datenfluss verfolgt ist · jede Reparatur bringt woanders einen neuen Fehler.

## Wenn wirklich keine Ursache im Code liegt
(Treiber, Browser-Eigenheit, Netz.) Dokumentieren, was untersucht wurde; Umgehung einbauen (Rückfall, Fehlermeldung,
Stufe senken); Diagnose-Ausgabe für das nächste Mal (`?diag`). In der Fehlerliste vermerken (Skill `fehler-triage`).
