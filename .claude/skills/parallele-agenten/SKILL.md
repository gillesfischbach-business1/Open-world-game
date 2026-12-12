---
name: parallele-agenten
description: Mehrere unabhängige Aufträge in „Lëtz Adventures“ gleichzeitig an Agenten/Pods vergeben – jeder in eigenem git-Worktree auf eigenem Branch, mit klarem Dateibesitz, danach zusammenführen und gemeinsam prüfen. Verwenden bei 2+ unabhängigen Aufgaben (z. B. Welt, Verkehr, Audio, Optik gleichzeitig) oder mehreren voneinander unabhängigen Fehlern.
---

# Parallele Agenten in Worktrees

> Herkunft: zusammengeführt und angepasst aus den Skills `dispatching-parallel-agents` und `using-git-worktrees` von
> **superpowers** (© 2025 Jesse Vincent, MIT-Lizenz, https://github.com/obra/superpowers).

**Kernsatz:** Ein Agent je unabhängigem Problembereich, jeder in seinem eigenen Arbeitsverzeichnis, alle gleichzeitig.

## Wann
- Aufgaben berühren **verschiedene Dateien** (siehe „Eigener Bereich“ in `.claude/agents/*.md`) und brauchen nicht das Ergebnis der anderen.
- Nicht parallel, wenn: Fehler hängen vermutlich zusammen; ein Ergebnis ist Eingabe des anderen (dann nacheinander,
  z. B. Welt-Grundrisse → Parkhaus-Bau); beide müssten dieselbe Datei umbauen.

## Ablauf
1. **Bereiche schneiden:** je Pod/Agent eine Liste der Dateien, die er ändern darf. Gemeinsame Datei `src/main.ts`:
   nur kleine Einbindungen (Import + wenige Zeilen). Neue Logik in neue Dateien.
2. **Worktrees anlegen** (vom Hauptrepo aus, nie im Hauptrepo arbeiten lassen):
   ```bash
   git -C <hauptrepo> worktree add <pfad>/wt/<team> -b <branch> main
   ln -s <hauptrepo>/node_modules <pfad>/wt/<team>/node_modules   # spart Installation
   ```
   Gibt es ein natives Worktree-Werkzeug der Umgebung, dieses bevorzugen.
3. **Gemeinsamen Auftrag schreiben** (eine Datei im Scratchpad, z. B. `BRIEF_GEMEINSAM.md`): Projekt, Regeln (kein Push,
   Commit-Form, Prüfbefehle, Budgets, Lizenzen), Dateibesitz, Absprachen zwischen Teams, Form des Abschlussberichts.
4. **Je Agent ein fokussierter Auftrag:** genauer Bereich, Ziel, Einschränkungen („ändere nicht …“), erwartete Rückgabe
   (Was gebaut, Prüfergebnis-Zeile, Bildschirmfoto-Pfade, Commit-Hash, offene Punkte). Kein Sitzungsverlauf, nur was er braucht.
5. **Alle Aufträge in einer Nachricht abschicken** – nur so laufen sie gleichzeitig. `npm test` nutzt freie Ports und ist parallel sicher.
6. **Zusammenführen** (Leitung):
   - Jeden Bericht lesen, **Diff selbst prüfen** (`git -C <wt> log --stat main..HEAD`) – Berichten nicht blind glauben.
   - Konflikte: gleiche Dateien? Reihenfolge festlegen (kleinste, unabhängigste zuerst).
   - Auf einem Integrations-Branch zusammenführen, dann **einmal den Gesamttest** auf dem Ergebnis (Skill `schnelltest`).
   - Bildschirmfotos der Teams nebeneinander ansehen: passt es zusammen (Stil, Licht, Maßstab)?
7. **Aufräumen:** Worktrees erst nach dem Zusammenführen entfernen (`git worktree remove <pfad>`); nie mit `--force`,
   wenn noch ungesicherte Dateien darin liegen – dann erst sichern oder den Menschen fragen.

## Typische Fehler
Zu breit („mach alles schöner“) · ohne Kontext (Agent weiß nicht, wo) · ohne Grenzen (Agent baut fremde Dateien um) ·
ohne Rückgabeform (man weiß nicht, was geändert wurde) · Ergebnis ungeprüft übernommen.
