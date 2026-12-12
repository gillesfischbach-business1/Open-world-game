---
name: leistungs-profil
description: Leistungsprofil einer Änderung oder Szene in „Lëtz Adventures“ erstellen – Zeichenaufrufe, Eckpunkte, Meshes, Materialien, Texturen, Download-Größe je Stufe messen und gegen die Budgets in .claude/docs/budgets.md stellen; Engpässe nach Wirkung ordnen. Verwenden vor und nach jedem großen Optik-Sprung, neuen Figuren/Fahrzeugen/Effekten oder wenn ein Pod sein Budget nennen muss. Echte Bildraten auf Geräten liefert der Skill device-performance.
---

# Leistungsprofil (Budgets im Code messen)

> Herkunft: angepasst aus dem Skill `perf-profile` von **Claude Code Game Studios** (© 2026 Donchitos, MIT-Lizenz);
> ergänzt den bestehenden Skill `device-performance` (echte Geräte), ersetzt ihn nicht.

## Grundsatz: „nicht gemessen“ ist kein „bestanden“
Fehlt eine Messung oder ein Budget, heißt der Befund **NICHT GEPRÜFT** – nie aus Nachbarwerten schätzen.
Bildraten im Container (SwiftShader) sind bedeutungslos und werden nie berichtet.

## 1. Umfang
Ein System (z. B. „neue Fassaden“, „Explosionen“) oder `gesamt`. Feste Kamera-Punkte wählen (Plaza, Hochöfen,
Straße mit Verkehr, Parkhaus) – dieselben vorher und nachher.

## 2. Budgets laden
`.claude/docs/budgets.md` (harte Grenzen + Richtwerte je Stufe). Stufen in `src/core/perf.ts`.

## 3. Messen (Playwright, je Stufe `?q=low` und `?q=high`, Handy-Profil wie im Gesamttest)
```js
// im Browser nach dem Laden (nach Bildern warten, nicht nach Sekunden)
const r = await page.evaluate(() => {
  const L = window.__letz, s = L.scene;
  const act = s.getActiveMeshes(), list = act.data.slice(0, act.length);
  const verts = list.reduce((a, m) => a + m.getTotalVertices() * Math.max(1, m.thinInstanceCount || 0), 0);
  return { meshes: s.meshes.length, aktiv: list.length, verts, materialien: s.materials.length, texturen: s.textures.length,
           zeichenaufrufe: L.engine._drawCalls?.current ?? null, stufe: L.perf.report().tier };
});
```
- **Zeichenaufrufe:** `engine._drawCalls` ist ein interner Zähler von Babylon.js (Name aus den Typdefinitionen von
  Babylon 9). Liefert er `null` oder dauerhaft 0, ist er nicht aktiv – dann im eigenen Modul eine
  `SceneInstrumentation` (`drawCallsCounter`) anlegen und über den Debug-Zugriff ausgeben. Den Wert erst nach einigen
  gerenderten Bildern lesen. (Dieser Weg ist noch nicht in einem Test erprobt – beim ersten Einsatz prüfen.)
- **Download:** `npm run build && du -sh dist` vorher/nachher; neue Dateien einzeln (`du -h`).
- **Texturen:** Kantenlängen der neuen Bilddateien (`python3 -c "from PIL import Image; …"` oder `file`).
- **Arbeit pro Bild:** neue Schleifen in `update()`-Funktionen über alle Objekte suchen (`grep -n "update(" src/…`).

## 4. Auswerten
Tabelle je Stufe: Messwert · Budget · Abstand · Urteil (im Budget / knapp / überschritten / NICHT GEPRÜFT).
Engpässe nach Wirkung ordnen:
| Ursache | typische Abhilfe |
|---|---|
| viele Zeichenaufrufe | Thin-Instances, Meshes zusammenführen, Materialien teilen, Atlas |
| viele Eckpunkte | Detailstufen, `_lo`-Modelle, Fernbereich vereinfachen |
| große Texturen/Download | kleinere Fassungen für Handy, WebP/KTX2, nachladen |
| Effekte | an Stufe `high`/`ultra` koppeln, Punktlichter auf Handy durch leuchtende Flächen ersetzen |
| CPU pro Bild | ferne Objekte pausieren, seltener aktualisieren |
Bewährte Maßnahmen und Fallen: `.claude/skills/device-performance/references/optimizations.md`.

## 5. Bericht
Kurz: was gemessen, Tabelle, die 3 wirksamsten Maßnahmen mit Besitzer, was **nur auf echtem Gerät** zu klären ist
(dann Skill `device-performance`, Messseite auf dem Galaxy S20 FE).
