---
name: branch-abschliessen
description: "Arbeit auf einem Branch/Worktree von „Lëtz Adventures“ sauber abschließen – wenn die Umsetzung fertig ist: Tests frisch laufen lassen, committen, Bericht schreiben und dem Menschen die Optionen (lokal zusammenführen, Pull Request, so lassen) vorlegen. Push auf main ist eine Veröffentlichung und braucht seinen Auftrag."
---

# Branch abschließen

> Herkunft: angepasst aus dem Skill `finishing-a-development-branch` von **superpowers** (© 2025 Jesse Vincent,
> MIT-Lizenz, https://github.com/obra/superpowers).

**Ablauf:** Prüfen → Commit → Umgebung erkennen → Optionen vorlegen → Wahl ausführen → aufräumen.

## 1. Prüfen (frisch, Skill `verifikation-vor-abschluss`)
```bash
npx tsc --noEmit && npm run build && npm test
```
Rot → Fehler melden und **aufhören**; erst beheben (Skill `systematisch-debuggen`). Nur Doku/`.claude/` geändert →
mindestens die Doku-Prüfung (Frontmatter, Verweise) laufen lassen und das im Bericht so sagen.

## 2. Commit auf dem eigenen Branch
- Deutsche Conventional Commits: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
- Körper: was und warum, Story-/Auftrags-Kennung (z. B. `Story: AAA-BELVAL-01`), Abschlusszeilen, wie sie die Sitzung vorgibt.
- Keine großen Binärdateien ohne Komprimierung; keine Geheimnisse; keine Modellnamen in Code oder Commits.

## 3. Umgebung erkennen
```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" && pwd -P); GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
WORKTREE=$(git rev-parse --show-toplevel); BRANCH=$(git branch --show-current)
```
`GIT_DIR != GIT_COMMON` → wir sind in einem Worktree.

## 4. Optionen vorlegen (Entscheidung des Menschen bzw. der beauftragenden Leitung)
```
Fertig. Was soll passieren?
1. Lokal nach main zusammenführen (noch nicht veröffentlichen)
2. Branch hochladen und Pull Request anlegen
3. Branch so lassen (später entscheiden)
```
- Wurde der Agent von einer Leitung beauftragt („kein Push, kein Merge“): **immer Option 3** und im Bericht Branch + Commit nennen.
- **Push auf `main` = Veröffentlichung** (Workflow baut den Zweig `spiel`, Windows-Programm, Pages) → nur mit ausdrücklichem
  Auftrag des Menschen, danach Skill `veroeffentlichung`.

## 5. Wahl ausführen
- **1 – lokal zusammenführen:** im Hauptrepo `git checkout main && git merge <branch>`, danach **auf dem Ergebnis** erneut
  `npm run build && npm test`. Rot → nichts löschen, untersuchen.
- **2 – Pull Request:** `git push -u origin <branch>`, PR über `gh api` (REST) anlegen, Link melden; Worktree behalten.
- **3 – so lassen:** „Branch <name> mit Commit <hash> bleibt in <worktree>.“

## 6. Aufräumen
Nur nach Option 1 (und nur Worktrees, die wir selbst angelegt haben): `git worktree remove <pfad>`, `git branch -d <branch>`.
Weigert sich git wegen ungesicherter Dateien → **nie `--force` aus eigenem Antrieb**: Dateiliste zeigen und fragen.
Verwerfen von Arbeit nur auf ausdrücklichen Wunsch des Menschen.

## Ausreden, die nicht zählen
„Tests liefen vorhin grün“ (nur der aktuelle Stand zählt) · „Er will es bestimmt veröffentlicht“ (er entscheidet) ·
„Push abgelehnt – dann eben mit Gewalt“ (nie `--force` ohne Auftrag).
