# Leistungsbudgets je Plattform

Besitz: `leistungs-analyst`. In AAA-Studios hat jede Plattform feste Budgets (Bildzeit, Speicher, Zeichenaufrufe,
Download). Hier sind es die Grafikstufen aus `src/core/perf.ts`. Jede neue Funktion nennt ihren Verbrauch gegen diese Tabelle.

## Ziele für die Bildrate (echte Geräte, gemessen mit `?bench`)
Quelle: `.claude/skills/device-performance/references/thresholds.md`.

| Ziel | Handy | PC |
|---|---|---|
| Ø FPS | ≥ 40 | ≥ 50 |
| 5 %-FPS | ≥ 30 | ≥ 40 |
| Ruckler (> 50 ms) | < 3 % | < 2 % |
| Laden bis spielbar (WLAN) | < 25 s | < 15 s |

## Mengen je Stufe (Stand `src/core/perf.ts`)

| Stufe | Wer | Pixel max. | Schatten | Menschen | Autos | Sichtweite |
|---|---|---|---|---|---|---|
| `low` | schwache Handys, **Galaxy S20 FE** | 0,45 MP | aus | 10 (+6 sitzend) | 10 | 1400 m |
| `mid` | gute Handys, schwache Laptops | 0,9 MP | 1024 | 20 (+12) | 20 | 3500 m |
| `high` | PCs | 2,2 MP | 2048 | 34 (+20) | 32 | 8000 m |
| `ultra` | Cloud-Grafikkarte (`?q=ultra`, Streaming) | 3,7 MP | 4096 | 48 (+28) | 44 | 8000 m |

Die Tabelle ist eine Abschrift; maßgeblich ist der Code. Wer die Presets ändert, passt diese Tabelle an.

## Harte Grenzen (werden geprüft)
| Grenze | Wert | Prüfung |
|---|---|---|
| Eckpunkte im Bild, Handy-Stufe | < 1,5 Mio. | `npm test` („Handy: Eckpunkte im Bild < 1,5 Mio.“) |
| Punktlichter auf Handy | keine | Code-Review (`review-anfordern`), Stufe `low`/`mid` |
| Konsolenfehler beim Laden | keine | `npm test` |
| Bedienelemente Handy | ≥ 44 px, keine Überlappung | `tools/devicetest/run.mjs` |

## Richtwerte (Startwerte – vom leistungs-analyst nach der ersten Messung zu bestätigen)
Diese Werte sind noch **nicht gemessen**. Sie sind Leitplanken, bis echte Zahlen vorliegen.

| Richtwert | `low` (Handy) | `high` (PC) | Messung |
|---|---|---|---|
| Zeichenaufrufe je Bild | möglichst < 400 | möglichst < 1500 | `window.__letz.scene` / `?diag` |
| Textur-Kantenlänge | ≤ 1024 px (`_lo`-Fassungen) | ≤ 2048 px | Skill `asset-abnahme` |
| Gleichzeitige Klänge | ≤ 12 | ≤ 32 | Audio-Prüfung |
| Zusätzlicher Download je Feature | im Bericht nennen; > 5 MB nur mit Begründung | – | `du -sh dist` vorher/nachher |

## Regel bei Überschreitung
1. Messen (Skill `leistungs-profil`, auf echtem Gerät `device-performance`).
2. Günstigere Lösung suchen (Thin-Instances, Zusammenführen, Detailstufe, an höhere Stufe koppeln).
3. Geht es nicht billiger: `kunst-direktion` + `qualitaet-leitung` entscheiden, notfalls `studio-leitung`.
