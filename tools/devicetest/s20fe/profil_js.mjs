/**
 * Prozessor-Profil auswerten: Stichproben des Chrome-Profilers je Quelldatei zusammenzählen.
 * Mit Sourcemaps (Build mit --sourcemap) wird jede Stichprobe ihrer ORIGINAL-Datei zugeordnet
 * (src/vehicles/traffic.ts, Babylon-Bereich, Havok-Physik …). Ergebnis: ms je Bild je System.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let SMC = null; try { SMC = require(path.resolve('node_modules/source-map-js')).SourceMapConsumer; } catch { /* ohne Sourcemaps nur nach Datei */ }
const karten = new Map();
function karte(url, dist) {
  if (karten.has(url)) return karten.get(url);
  let k = null;
  try { const f = path.join(dist, new URL(url).pathname) + '.map'; if (SMC && fs.existsSync(f)) k = new SMC(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch { /* egal */ }
  karten.set(url, k); return k;
}
/** Original-Quelle → Gruppe für den Bericht */
export function gruppe(src, fn) {
  if (!src) return fn === '(garbage collector)' ? 'Speicherbereinigung (GC)' : fn === '(program)' ? null : fn === '(idle)' ? null : 'unbekannt';
  if (/\.wasm|havok/i.test(src)) return 'Havok-Physik';
  const b = src.match(/@babylonjs\/core\/(?:dist\/)?([^/]+)\//); if (b) return 'Babylon: ' + b[1];
  if (/node_modules/.test(src)) return 'Bibliothek: ' + (src.match(/node_modules\/(@[^/]+\/[^/]+|[^/]+)/)?.[1] ?? '?');
  const s = src.match(/src\/(.+)$/); return s ? 'Spiel: ' + s[1] : src.split('/').slice(-2).join('/');
}
export async function profilAuswerten(profile, bilder, dist) {
  const self = new Map(); const byId = new Map(profile.nodes.map(n => [n.id, n]));
  for (let i = 0; i < profile.samples.length; i++) { const id = profile.samples[i], dt = (profile.timeDeltas[i] || 0) / 1000; self.set(id, (self.get(id) || 0) + dt); }
  const sum = {};
  for (const [id, ms] of self) {
    const n = byId.get(id); const cf = n.callFrame; let src = null;
    if (cf.url && /\.js/.test(cf.url)) { const k = karte(cf.url, dist); src = cf.url; if (k) { const o = k.originalPositionFor({ line: cf.lineNumber + 1, column: cf.columnNumber }); if (o && o.source) src = o.source; } }
    else if (cf.url && /\.wasm/.test(cf.url)) src = cf.url; else if (cf.url === '' && /wasm/.test(cf.functionName)) src = 'havok.wasm';
    const g = gruppe(src, cf.functionName); if (!g) continue;
    sum[g] = (sum[g] || 0) + ms;
  }
  return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, +(v / bilder).toFixed(3)]).sort((a, b) => b[1] - a[1]));
}
