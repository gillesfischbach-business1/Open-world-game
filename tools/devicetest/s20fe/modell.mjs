/**
 * Kostenmodell Galaxy S20 FE (Snapdragon 865 / Adreno 650) für den S20-FE-Simulator.
 *
 * Eine Bildzeit auf dem Handy entsteht an drei Stellen, die parallel arbeiten (das Langsamste bestimmt):
 *  - Grafikchip (GPU):     Pixelarbeit + Eckpunkte + fester Preis je Zeichenaufruf
 *  - Treiber/GPU-Prozess:  Chrome übersetzt jeden Zeichenaufruf (WebGL → GLES) – fester Preis je Aufruf
 *  - Prozessor (JS):       Spiel-Logik, Physik, Animationen, Babylon-Szenenverwaltung
 *
 * Gemessen im Simulator (Software-Grafik „SwiftShader“ auf dem Container-Prozessor):
 *  - swMs:   Zeit je Zeichenaufruf in SwiftShader (enthält Pixel-Shader × Abdeckung × Überzeichnung + Eckpunkte)
 *  - verts:  verarbeitete Eckpunkte (inkl. Instanzen)
 *  - draws:  Zeichenaufrufe
 *  - jsMs:   JavaScript-Zeit je Bild auf dem Container-Prozessor
 *
 * Umrechnung mit Eichwerten (kalibrierung.json), geeicht an ECHTEN Messungen auf dem S20 FE des Nutzers
 * (Leistungstest/Diagnose vom 27.–29.11.2026 mit den damaligen Spielständen, siehe kalibrierung.json → „anker“).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const K = JSON.parse(fs.readFileSync(path.join(HERE, 'kalibrierung.json'), 'utf8')).werte;

/** Bestandteile (für „was kostet am meisten?“) – nach Babylon-Mesh-Namen */
export const KAT = [
  ['Blëtz', /bletz|lion|loewe|mähne|maehne/i],
  ['Menschen & Hunde', /mensch|person|human|people|hund|dog|npc|rocketbox|kopf|haar|cop|polizist|figur/i],
  ['Fahrzeuge', /auto|car\b|car_|wagen|bus|reifen|rad_|police|streife|lkw|van|fahrzeug|kennzeichen|plate|debris|truemmer/i],
  ['Gras', /gras|grass/i],
  ['Bäume & Büsche', /baum|tree|busch|bush|hecke|laub|krone|stamm|allee/i],
  ['Gebäude', /lod2|haus|gebaeude|gebäude|building|fassade|facade|dach|roof|block|city|wand|bahnhof|rockhal|uni|turm|tower/i],
  ['Hochöfen & Industrie', /hochofen|furnace|ofen|winderhitzer|industrie|rohr|kamin|gerüst|geruest/i],
  ['Parkhäuser', /parkhaus|garage|rampe|ebene/i],
  ['Boden & Straßen', /gelaende|gelände|strass|straß|gehweg|markier|platz|boden|ortho|weg|gleis|schiene|wasser|asphalt|bord|parkplatz|ground/i],
  ['Straßenmöbel & Licht', /laterne|lamp|ampel|signal|bank|schild|zaun|poller|mast|prop|bin|muell|müll|sitz|tisch|cafe|café|kiosk/i],
  ['Himmel & Wetter', /himmel|sky|wolke|cloud|stern|sonne|mond|regen|rain|nebel|fog/i],
  ['Effekte', /blitz|zap|funken|spark|partikel|particle|glow|flare|explos|rauch|smoke|staub|dust|fx/i],
];
export function kategorie(d, pass) {
  if (pass === 'schatten') return 'Schatten';
  if (!d.m) return d.n <= 6 ? 'Nachbearbeitung' : 'Sonstiges';
  for (const [k, re] of KAT) if (re.test(d.m)) return k;
  return 'Sonstiges';
}

/** Durchgänge einordnen: Hauptbild, Schatten (quadratisch, 512–4096), Nachbearbeitung, Sonstiges */
function passArt(p, render) {
  if (p.w === p.h && [512, 1024, 2048, 4096].includes(p.w) && !(p.w === render[0] && p.h === render[1])) return 'schatten';
  if (Math.abs(p.w - render[0]) <= 2 && Math.abs(p.h - render[1]) <= 2) return 'bild';
  return 'neben';
}

/** Schätzung für einen Ort (ein Eintrag aus s20fe.mjs) */
export function schaetze(e) {
  const f = e.frames[0]; if (!f) return { bildMs: NaN, fps: 0, engpass: '?', teile: {} };
  // zwei gemessene Bilder am selben Ort: je Zeichenaufruf das Minimum (Störungen durch andere Prozesse herausfiltern)
  const g = e.frames[1]; if (g && g.list.length === f.list.length) f.list.forEach((d, i) => { const h = g.list[i]; if (h.m === d.m && h.n === d.n) d.ms = Math.min(d.ms, h.ms); });
  const teile = {}; let gpu = 0, sw = 0;
  const art = new Map(f.passes.map(p => [`${p.fb}:${p.w}x${p.h}`, passArt(p, e.render)]));
  for (const d of f.list) {
    const pass = art.get(`${d.fb}:${d.w}x${d.h}`) || 'neben';
    const k = kategorie(d, pass);
    const ms = K.swFaktor * d.ms + K.proEckpunkt * d.n + K.proAufrufGpu;
    teile[k] = (teile[k] || 0) + ms; gpu += ms; sw += d.ms;
  }
  // Löschen/Auflösen der Render-Ziele: Speicherbandbreite je Pixel
  const ziele = f.passes.reduce((a, p) => a + p.w * p.h, 0);
  const band = ziele * K.proZielPixel; gpu += band; teile['Render-Ziele (Bandbreite)'] = band;
  const treiber = f.draws * K.proAufrufTreiber;
  const js = Math.min(...e.cpuJsMs) * K.cpuFaktor;
  const bildMs = Math.max(gpu, treiber, js) + K.fix;
  const engpass = gpu >= treiber && gpu >= js ? 'Grafikchip' : treiber >= js ? 'Zeichenaufrufe (Treiber)' : 'Prozessor';
  return { bildMs: +bildMs.toFixed(2), gpuMs: +gpu.toFixed(2), treiberMs: +treiber.toFixed(2), jsMs: +js.toFixed(2), swMs: +sw.toFixed(1),
    fps: Math.min(60, Math.round(1000 / bildMs)), engpass, teile: Object.fromEntries(Object.entries(teile).map(([k, v]) => [k, +v.toFixed(2)])) };
}

const urteil = fps => fps >= 50 ? 'flüssig' : fps >= 30 ? 'spielbar' : 'ruckelt';

/** Bericht (Markdown, deutsch) */
export function bericht(r) {
  const z = [];
  z.push(`# S20-FE-Simulator: ${r.name}`, '');
  z.push(`Stufe **${r.stufe.tier}**, Auflösung ${r.stufe.render.join(' × ')} Pixel (Skalierung ${r.stufe.scale}), ${r.stufe.backend}. Geladen (Software-Grafik) in ${r.ladeS.toFixed(0)} s.`);
  z.push(`Geschätzt mit Eichstand „${JSON.parse(fs.readFileSync(path.join(HERE, 'kalibrierung.json'), 'utf8')).stand}“. Echte Bildraten liefert nur das Handy selbst (?bench).`, '');
  const ab = new Map();
  for (const e of r.ergebnisse) { const a = ab.get(e.abschnitt) || []; a.push(e); ab.set(e.abschnitt, a); }
  z.push('| Abschnitt | geschätzte FPS (Ø / schlechtester Ort) | Bildzeit ms | Engpass | Zeichenaufrufe | Eckpunkte (Mio.) |', '|---|---|---|---|---|---|');
  for (const [name, a] of ab) {
    const ms = a.map(e => e.schaetzung.bildMs), avg = ms.reduce((x, y) => x + y, 0) / ms.length, worst = Math.max(...ms);
    const fpsAvg = Math.min(60, Math.round(1000 / avg)), fpsW = Math.min(60, Math.round(1000 / worst));
    const dc = Math.round(a.reduce((x, e) => x + (e.frames[0]?.draws ?? 0), 0) / a.length), vt = a.reduce((x, e) => x + (e.frames[0]?.verts ?? 0), 0) / a.length / 1e6;
    const eng = [...new Set(a.map(e => e.schaetzung.engpass))].join(', ');
    z.push(`| ${name} | ${fpsAvg} / ${fpsW} (${urteil(fpsW)}) | ${avg.toFixed(1)} | ${eng} | ${dc} | ${vt.toFixed(2)} |`);
  }
  // teuerste Bestandteile über alle Orte
  const sum = {}; for (const e of r.ergebnisse) for (const [k, v] of Object.entries(e.schaetzung.teile)) sum[k] = (sum[k] || 0) + v / r.ergebnisse.length;
  const tot = Object.values(sum).reduce((a, b) => a + b, 0) || 1;
  z.push('', '## Was der Grafikchip pro Bild tut (Durchschnitt aller Orte)', '', '| Bestandteil | ms | Anteil |', '|---|---|---|');
  for (const [k, v] of Object.entries(sum).sort((a, b) => b[1] - a[1])) z.push(`| ${k} | ${v.toFixed(2)} | ${(v / tot * 100).toFixed(0)} % |`);
  const js = r.ergebnisse.map(e => e.schaetzung.jsMs), tr = r.ergebnisse.map(e => e.schaetzung.treiberMs);
  z.push('', `Prozessor (JavaScript) je Bild: ${Math.min(...js).toFixed(1)}–${Math.max(...js).toFixed(1)} ms · Treiber (Zeichenaufrufe): ${Math.min(...tr).toFixed(1)}–${Math.max(...tr).toFixed(1)} ms.`);
  const mem = r.ergebnisse.at(-1); if (mem) z.push(`Grafikspeicher (grob): Texturen ${mem.texMB.toFixed(0)} MB, Puffer ${mem.bufMB.toFixed(0)} MB.`);
  if (r.fehler.length) z.push('', 'Seitenfehler: ' + r.fehler.slice(0, 3).join(' | '));
  return z.join('\n') + '\n';
}
