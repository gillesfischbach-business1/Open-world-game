# Faarwen in der Cloud spielen

**Ziel:** Das Spiel wird auf einem Server mit Grafikkarte berechnet. Das Handy bekommt nur ein Video
und schickt Tasten/Touch zurück. So läuft die höchste Grafikstufe (`ultra`) auch auf einfachen Handys.

Faarwen läuft aber **auch ohne Cloud** direkt im Handy-Browser (Stufen `low`/`mid`). Die Cloud ist ein Zusatz.

## 1. Was schon funktioniert (getestet)

Der vorhandene Streaming-Server im Hauptprojekt (`server/`) kann Faarwen ausliefern:

```bash
cd faarwen && npm install && npm run build && cd ..
cd server && npm ci && cd ..
GAME_DIR=faarwen/dist PLAY_PAGE=play-faarwen.html node server/server.mjs
# Spieler öffnen: http://<server>:7860/
```

- Server startet einen Browser mit dem Spiel (`?stream&q=ultra`), nimmt das Bild auf, kodiert es als **H.264**
  (auf Grafikkarten mit Hardware-Encoder) und schickt es per **WebSocket** an alle Zuschauer.
- `play-faarwen.html` hat die Knöpfe PULS, E, AUTO, FARBE, MENÜ, SPRUNG und einen Joystick.
- Ohne Grafikkarte (Test hier): 30 Bilder/s Video, aber geringe Auflösung – nur zum Ausprobieren.

## 2. Recherche: Open-Source-Cloud-Gaming

| Projekt | Lizenz | Übertragung | Browser? | Passt zu Faarwen? |
|---|---|---|---|---|
| **Selkies** | MPL-2.0 | WebRTC (oder WebSocket), NVENC, Touch | ✅ | **Beste Wahl für später** – streamt einen ganzen Linux-Desktop/Browser, ausgereift, Docker-Images |
| **neko** | Apache-2.0 | WebRTC | ✅ | Gut für „gemeinsam zuschauen“, eine Sitzung für viele |
| **Wolf** (Games on Whales) | MIT | Moonlight-Protokoll | ❌ (App nötig) | Nein – Spieler bräuchten die Moonlight-App |
| **Sunshine + Moonlight** | GPL-3.0 | eigenes Protokoll | ❌ | Nein – App nötig |
| **Pixel Streaming** | Unreal-Lizenz | WebRTC | ✅ | Nur für Unreal-Spiele |
| **Eigener Weg** (dieses Repo) | – | WebSocket + H.264 | ✅ | **Jetzt schon fertig**, einfach, eine Verbindung über Port 443 |

**Warum nicht WebRTC sofort?** WebRTC ist schneller (weniger Verzögerung), braucht aber für Handys im Mobilfunknetz
meist einen zusätzlichen **TURN-Server** (z. B. *coturn*) auf Port 443. Das ist mehr Aufwand. WebSocket geht immer durch.

## 3. Wo kann der Server laufen? (Preise Stand Ende 2026, bitte vor Buchung prüfen)

| Anbieter | Grafikkarte | Preis | Hinweis |
|---|---|---|---|
| **Scaleway** (Paris) | NVIDIA L4 | ~0,80 €/Stunde | Europa, nah an Luxemburg → kurze Verzögerung; stundenweise |
| **Hetzner** (Deutschland/Finnland) | RTX 4000 Ada (GEX44) | ~185–215 €/Monat | Günstig bei Dauerbetrieb |
| Vast.ai | verschiedene | ab ~0,20 $/Stunde | Billig, aber wechselnde Qualität |
| RunPod | verschiedene | ab ~0,30 $/Stunde | Kein UDP → nur WebSocket-Weg |
| Hugging Face Spaces | verschiedene | ab ~0,40 $/Stunde | Nur HTTPS; Hardware-Encoder nicht sicher |

**Wichtig:** A100- und H100-Karten haben **keinen Video-Encoder** (NVENC) – ungeeignet. L4, T4, RTX-Karten sind richtig.

Eine Grafikkarte schafft etwa **4–8 Spieler gleichzeitig** (je ein Browser), abhängig von Auflösung.

## 4. Empfehlung

1. **Jetzt:** Spiel normal im Browser veröffentlichen (kostet nichts). Für Cloud-Tests **Scaleway L4 stundenweise**
   mit dem fertigen WebSocket-Server (`server/cloud-start.sh`, mit `GAME_DIR`/`PLAY_PAGE` wie oben).
2. **Wenn viele Spieler kommen:** pro Spieler ein Selkies-Container (WebRTC) + coturn auf Port 443,
   davor ein kleiner Verteiler, der freie Plätze zuweist. Dauerbetrieb dann eher Hetzner.

Die Entscheidung über Geld (Anbieter buchen) liegt beim Besitzer.
