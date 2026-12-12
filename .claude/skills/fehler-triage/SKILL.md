---
name: fehler-triage
description: Fehlermeldungen für „Lëtz Adventures“ aufnehmen und einstufen – wenn der Mensch einen Fehler meldet (oft mit Handy-Foto), Tests rot werden, Spieltests Probleme zeigen oder die Fehlerliste wächst. Trennt Schwere (Wirkung) von Dringlichkeit (wann), weist Pod/Besitzer zu, erkennt Häufungen.
---

# Fehler-Triage

> Herkunft: angepasst aus den Skills `bug-triage` und `bug-report` von **Claude Code Game Studios**
> (© 2026 Donchitos, MIT-Lizenz).

Liste: `.claude/produktion/fehlerliste.md` (Besitz `produzent`; QA empfiehlt, die Produktion entscheidet die Dringlichkeit).

## 1. Meldung aufnehmen
Aus Text und Foto des Menschen herauslesen (Foto mit dem Read-Werkzeug ansehen, beschreiben was zu sehen ist):
- **Was** ist falsch (beobachtet) und **was** wäre richtig (erwartet)?
- **Wo:** Ort in Belval, Uhrzeit im Spiel, zu Fuß/im Auto, Menü.
- **Gerät:** Modell, Browser (z. B. Galaxy S20 FE, Samsung Internet), Stufe (aus `?debug` bzw. 3× auf die Uhr tippen).
- **Häufigkeit:** immer / manchmal / einmal.
Fehlt Wichtiges: einfache Rückfrage („Passiert das auch, wenn du das Spiel neu lädst?“) – nicht mit Fachbegriffen.

## 2. Nachstellen
Geräte-Emulation (`tools/devicetest/run.mjs`, Profil wie das Gerät) oder Playwright-Skript; Bildschirmfoto als Beleg.
Nicht nachstellbar → als „nur auf echtem Gerät“ markieren, Messseite/`?diag` anbieten (Skill `device-performance`).

## 3. Einstufen
| Schwere | Bedeutung |
|---|---|
| **S1** | Absturz, Spiel lädt nicht, Fortschritt verloren, Steuerung tot |
| **S2** | Kernfunktion kaputt (Springen, Fahren, Blitz, Mission nicht lösbar), aber spielbar |
| **S3** | eingeschränkt oder unschön, Umweg möglich (Optik, falsche Texte, Klang fehlt teilweise) |
| **S4** | Schönheitsfehler ohne Einfluss |

| Dringlichkeit | Bedeutung |
|---|---|
| **P1** | diese Runde – blockiert Test/Veröffentlichung, Rückschritt, oder vom Menschen ausdrücklich beklagt |
| **P2** | vor dem nächsten Gate |
| **P3** | Vorrat |
| **P4** | bewusst nicht (Grund notieren) |
Schwere und Dringlichkeit getrennt denken: ein S3-Optikfehler auf dem Startbild kann P1 sein.

## 4. Zuweisen
Pod und Besitzer nach Dateibereich (`.claude/agents/*.md`, „Eigener Bereich“). Beleg-Art festlegen
(Prüfblock, Bildschirmfoto, Gerätemessung) – ohne diesen Beleg darf der Eintrag nicht auf „behoben“.

## 5. Häufungen erkennen
- ≥ 3 Fehler im selben System → Qualitätsproblem im System, Leitung informieren (Review, ggf. Umbau).
- Fehler in etwas, das als fertig galt → Rückschritt: P1 + Regressionstest (Skill `test-zuerst`).
- Viele Fehler nur auf Handy/Samsung Internet → `kompatibilitaets-tester` + `leistungs-analyst`.

## 6. Eintragen
Zeile in `.claude/produktion/fehlerliste.md`: Nr. (F-NNN), Datum, Quelle, Beschreibung, Schwere, Dringlichkeit,
Pod/Besitz, Beleg nötig, Status. Bei mehr als 3 offenen P1: `studio-leitung` informieren (erst stabilisieren, dann Neues).
