---
name: spieltest-bericht
description: Spieltest für „Lëtz Adventures“ planen und auswerten – Rückmeldungen des Menschen (Text, Handy-Fotos, Videos), eigene Spielrunden per Playwright oder Notizen in einen strukturierten Bericht verwandeln (erste Eindrücke, Spielfluss, Schmerzpunkte, Verwirrung, Freude, Fehler, Empfehlungen). Verwenden nach jeder größeren Runde und vor Gates.
---

# Spieltest-Bericht

> Herkunft: angepasst aus dem Skill `playtest-report` von **Claude Code Game Studios** (© 2026 Donchitos, MIT-Lizenz).

Ablage: `.claude/produktion/spieltest-<JJJJ-MM-TT>.md`. Abnahme durch `kreativ-direktion` und `design-direktion`.

## Zwei Wege
1. **Mensch spielt** (die wichtigste Quelle): ihm einen kurzen Auftrag geben, z. B. „Lauf von der Plaza zu den Hochöfen,
   spring auf etwas Hohes, klau ein Auto, fahr ins Parkhaus, lass dich von der Polizei jagen. Schick mir danach 3 Fotos und
   sag mir in einem Satz, was am meisten nervt und was Spaß macht.“ Seine Worte wörtlich übernehmen.
2. **Eigene Spielrunde** (Ersatz, kein Gefühlsurteil): Playwright fährt eine feste Route mit Eingaben, macht an festen
   Punkten Bildschirmfotos; Bilder ansehen und nüchtern beschreiben. Bildraten hier nicht bewerten.

## Vorlage
```markdown
# Spieltest <Datum>
- Stand: Branch/Commit · Gerät/Browser · Stufe · Eingabe (Touch/Tastatur/Gamepad) · Dauer
- Fokus: <was geprüft wurde>

## Erste Eindrücke (erste 5 Minuten)
- Ziel verstanden? Steuerung verstanden? Stimmung (begeistert/verwirrt/gelangweilt/genervt)?

## Spielfluss
- Was gut funktioniert:
- Schmerzpunkte (je mit Schwere hoch/mittel/niedrig):
- Verwirrung (wo und warum):
- Freude-Momente:

## Säulen-Check (`.claude/docs/vision.md`)
| Säule | Eindruck | Beleg (Foto/Zitat) |
| Echtes Belval | | |
| Blitz-Action | | |
| Lëtzebuergesch | | |
| Läuft überall | | |

## Fehler
| # | Beschreibung | Schwere | Nachstellbar |

## Empfehlungen (je mit Besitzer)
```

## Auswertung
- Fehler → Skill `fehler-triage` (Fehlerliste).
- Gefühlsprobleme in Zahlen übersetzen lassen (`systeme-designer`): „Sprung zu kurz“ → Ziel-Scheitelhöhe.
- Wiederkehrende Kritik aus mehreren Tests oben anstellen; Einzelmeinungen als solche kennzeichnen.
