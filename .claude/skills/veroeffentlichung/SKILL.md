---
name: veroeffentlichung
description: "Neue Fassung von „Lëtz Adventures“ veröffentlichen – nur auf ausdrücklichen Auftrag des Menschen: Freigabe-Checkliste, Push auf main, Workflows (Gesamttest, Spiel-Zweig „spiel“, Pages, Windows-Programm) überwachen, Spiel-Link selbst prüfen, Änderungsnotizen für Spieler schreiben."
---

# Veröffentlichung

> Herkunft: angepasst aus den Skills `release-checklist` und `patch-notes` von **Claude Code Game Studios**
> (© 2026 Donchitos, MIT-Lizenz).

Besitz: `betrieb-leitung` mit `build-release-ingenieur`; Freigabe durch `qualitaet-leitung`; Auftrag nur vom Menschen.

## 0. Auftrag?
Ein Push auf `main` **ist** die Veröffentlichung (öffentlicher Link). Ohne ausdrücklichen Auftrag des Menschen: hier aufhören
und fragen. Kostenpflichtige Schritte (Cloud-Rechner, Signatur-Zertifikate) ebenfalls nur nach Freigabe.

## 1. Freigabe-Checkliste
- [ ] Schnelltest BESTANDEN auf genau dem Stand, der veröffentlicht wird (Skill `schnelltest`), Ergebnis-Zeile notiert.
- [ ] Keine offenen S1-Fehler, keine neuen S2 ohne Entscheidung (`.claude/produktion/fehlerliste.md`).
- [ ] Handy-Budget eingehalten; bei großen Optik-Änderungen Messung auf echtem Gerät (Skill `device-performance`) oder als ungeprüft benannt.
- [ ] `CREDITS.md` vollständig für alle neuen Inhalte; keine Marken/Logos.
- [ ] Spieltexte zweisprachig, keine Platzhalter.
- [ ] Versionsnummer in `package.json` angehoben (bei sichtbaren Änderungen).

## 2. Veröffentlichen
```bash
git checkout main && git merge --no-ff <branch>   # oder Pull Request zusammenführen
git push origin main
```
Workflows (`.github/workflows/`): `tests.yml` (Gesamttest), `pages.yml` (Build → Zweig `spiel`, ggf. Pages), `windows.yml` (Windows-Programm).
Überwachen über die REST-Schnittstelle, z. B. `gh api repos/<besitzer>/<repo>/actions/runs?branch=main --jq '.workflow_runs[:3][] | [.name,.status,.conclusion] | @tsv'`.

## 3. Nachprüfen (selbst, nicht annehmen)
- Alle drei Workflows `success`.
- Spiel-Link https://raw.githack.com/gillesfischbach-business1/open-world-game/spiel/index.html lädt (Playwright, Bildschirmfoto ansehen;
  Achtung: der Dienst puffert, ggf. einige Minuten warten oder Commit-Link verwenden).
- Windows-Release „windows-neuste“ vorhanden, Selbsttest im Lauf grün.

## 4. Änderungsnotizen für Spieler
Aus `git log <letzte-version>..main --oneline` eine kurze Liste in einfacher Sprache, Lëtzebuergesch + Deutsch, ohne Technikbegriffe:
„Blëtz spréngt elo vill méi héich / Blëtz springt jetzt viel höher“. Dem Menschen zum Teilen geben.

## 5. Wenn etwas schiefgeht
Workflow rot → Ursache suchen (Skill `systematisch-debuggen`), Fehlerbehebung als neuer Commit. Kein `git push --force` auf `main`.
Spiel kaputt veröffentlicht → letzten guten Stand per `git revert` wiederherstellen (neuer Commit), Mensch informieren.
