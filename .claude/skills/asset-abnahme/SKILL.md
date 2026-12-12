---
name: asset-abnahme
description: Fremde oder neue Inhalte für „Lëtz Adventures“ abnehmen (Outsourcing-/Asset-Abnahme) – Modelle, Texturen, Klänge, Musik, Stimmen, Daten (OSM, LOD2) vor dem Einbau auf Lizenz, Herkunft, Größe, Eckpunkte, Format, Handy-Fassung und Wirkung im Spiel prüfen. Verwenden bei jedem Download aus Poly Haven, ambientCG, OpenGameArt, Freesound, Quaternius, data.public.lu usw. und bei selbst erzeugten großen Dateien.
---

# Asset-Abnahme

> Herkunft: angepasst aus den Skills `asset-audit` und `asset-spec` von **Claude Code Game Studios**
> (© 2026 Donchitos, MIT-Lizenz) und der üblichen Outsourcing-Praxis (Kriterien vorab, Probestück, Prüfung im Spiel,
> Abnahme festhalten) – siehe `.claude/docs/aaa-studio-praxis.md`.

Besitz: `asset-pipeline` (Durchführung), `tech-artist` (Technik), `kunst-direktion` bzw. `audio-direktion` (Urteil).

## 1. Vorab: Auftrag mit Kriterien
Bevor gesucht oder erzeugt wird: Was genau (z. B. „Schritte auf Pflaster, 6 Varianten“), Stil (`.claude/docs/vision.md`),
Ziel-Stufe, Budget (`.claude/docs/budgets.md`), Format. Bei Mengen erst **ein Probestück** komplett durch die Abnahme.

## 2. Lizenz und Herkunft (K.-o.-Kriterium)
- Erlaubt: **CC0, CC-BY, MIT, ODbL**; luxemburgische Behördendaten (data.public.lu, CC0). CC-BY-NC/-ND und unklare Lizenzen:
  **nicht verwenden**, Mensch fragen.
- Quelle als Link, Urheber, Lizenz notieren → Eintrag in `CREDITS.md` (gleiches Tabellenformat).
- Keine echten Marken, Logos, Markennamen, Nummernschilder echter Personen; keine Nachbauten fremder Spiele;
  keine Google-Street-View-Bilder; Fotos von Belval nur als **Vorlage**, nicht im Spiel, außer Lizenz erlaubt es.
- Gesperrt im Netz dieser Umgebung: kenney.nl, sonniss.com, poly.pizza, overpass-api.de.

## 3. Technische Prüfung
| Art | Prüfen | Richtwert |
|---|---|---|
| Modell | Format GLB/glTF, Eckpunkte, Materialzahl, Maßstab (Meter), Ursprung, Normalen | Handy-Fassung `_lo` vorhanden; wenige Materialien |
| Textur | Kantenlänge, Format (WebP/KTX2/JPG), Kachelbarkeit | Handy ≤ 1024 px |
| Klang | Format (MP3/OGG/WebM), Länge, Lautheit, Stille am Anfang | kurz, komprimiert, keine Übersteuerung |
| Musik/Stimme | Lizenz für Veröffentlichung, Länge, Lautheit | Quelle in `CREDITS.md` |
| Daten | Koordinatensystem, Vollständigkeit, Größe nach Umwandlung | x = Osten, z = Süden, y = oben, Meter |
Größe jeder Datei vorher/nachher nennen (`du -h`).

## 4. Im Spiel prüfen (erst dann gilt es als geliefert)
- Einbauen, `npm run build`, Spiel laden: keine Konsolenfehler.
- Bildschirmfoto an festem Punkt (Desktop + Handy-Profil) **ansehen**: Maßstab, Farbe, Stil passen?
- Handy-Budget: Gesamttest-Zeile Eckpunkte grün; Zeichenaufrufe nach Skill `leistungs-profil`.
- Klänge: Ereignis löst Klang aus (Prüfung über Debug-Zugriff); **Anhören ist hier nicht möglich** → Mensch bitten.

## 5. Abnahme festhalten
Im Übergabebericht je Inhalt eine Zeile:
`<Datei> · Quelle/Lizenz · Größe · Eckpunkte/Kantenlänge · Bild <pfad> · Urteil (abgenommen / nachbessern / abgelehnt) · geprüft von <agent>`.
Abgelehnt → Datei nicht committen.
