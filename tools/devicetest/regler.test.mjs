// Prüft die laufende Nachregelung (PerfManager) ohne Browser – mit nachgestellten Bildzeiten.
// Anlass: echte Messung Galaxy S20 FE (14.12.2026): kurze Ladehänger direkt nach dem Start (8 und 22 FPS im
// ersten Sekundenfenster) bauten drei Stufen ab (Animationen, Menschen-Sichtweite, weniger Menschen). Danach lief
// das Spiel mit 59 FPS, holte aber zuerst die Auflösung bis 118 % zurück – die Menschen blieben bis zum Ende weg.
// Aufruf: node tools/devicetest/regler.test.mjs   (Node ≥ 22.18, liest TypeScript direkt)
const mem = new Map();
Object.assign(globalThis, {
  window: { devicePixelRatio: 2.625 }, innerWidth: 360, innerHeight: 800, screen: { width: 360, height: 800 },
  location: { search: '' }, localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) },
});
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) Mobile', maxTouchPoints: 5, hardwareConcurrency: 8, deviceMemory: 4, userAgentData: { mobile: true } }, configurable: true });
globalThis.window.ontouchstart = null;
globalThis.document = { hidden: false, createElement: () => ({ getContext: () => ({ getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'Adreno (TM) 650' }) }) };
const { PerfManager } = await import('../../src/core/perf.ts');

let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log(`${ok ? 'OK  ' : 'FEHL'} ${name} – ${info}`); };
function neu(gelernt) {
  mem.clear(); if (gelernt) mem.set('letz-perf-v1', JSON.stringify(gelernt)); const pm = new PerfManager(); const st = { scale: 0, animView: null, peopleView: null, maxPeople: null, trafficView: null, farClip: null };
  pm.attach({ scale: v => st.scale = v, ssao: () => {}, shadows: () => {}, bloom: () => {}, animView: v => st.animView = v, peopleView: v => st.peopleView = v,
    maxPeople: v => st.maxPeople = v, trafficView: v => st.trafficView = v, farClip: v => st.farClip = v });
  return { pm, st };
}
/** Sekunden mit gleichmäßigen Bildern (fps); hang = einzelne lange Bilder (Sekunden) am Anfang */
const lauf = (pm, sek, fps, hang = []) => { for (let s = 0; s < sek; s++) { let t = 0; for (const h of (s === 0 ? hang : [])) { pm.frame(h); t += h; } while (t < 1) { pm.frame(1 / fps); t += 1 / fps; } } };

// 1. Ladehänger nach dem Start: 59 FPS, aber in zwei Fenstern je ein Hänger von 0,6 s bzw. 0,35 s (Shader übersetzen, Daten nachladen)
{
  // wie auf dem Handy: dort gelernt Stufe low mit Auflösung 100 % (bei 360 px Breite zugleich die Untergrenze)
  const { pm } = neu({ gpu: 'Adreno (TM) 650', tier: 'low', fps: 2, scale: 1 }); lauf(pm, 5, 59);
  lauf(pm, 1, 59, [0.6, 0.3]); lauf(pm, 1, 59, [0.35]); lauf(pm, 10, 59);
  const r = pm.report();
  check('Kurze Ladehänger bauen nichts ab', r.steps.length === 0 && !r.log.some(l => /FPS → Auflösung/.test(l) && +/(\d+) FPS/.exec(l)[1] < 30), `Abbau-Schritte: ${r.steps.join(', ') || 'keine'}; Protokoll: ${r.log.slice(1).join(' | ') || '–'}`);
}
// 2. Wirklich zu langsam (gleichmäßig 18 FPS) → Regler muss weiterhin abbauen
{
  const { pm } = neu(); lauf(pm, 12, 18);
  const r = pm.report();
  check('Gleichmäßig zu langsam baut weiter ab', r.steps.length >= 2 || r.scale < r.maxScale * 0.9, `Schritte ${r.steps.length}, Auflösung ${r.scale}/${r.maxScale}`);
}
// 3. Erholung: nach Abbau wieder flüssig → erst Inhalte (Menschen) zurück, Auflösung über 100 % erst danach
{
  const { pm, st } = neu(); lauf(pm, 5, 59); lauf(pm, 4, 15); // echter Einbruch → Abbau
  const nachAbbau = pm.report().steps.length;
  lauf(pm, 90, 59);
  const r = pm.report();
  check('Erholung holt abgebaute Inhalte zurück', nachAbbau > 0 && r.steps.length === 0, `nach Abbau ${nachAbbau} Schritte, nach 90 s flüssig noch ${r.steps.length} (${r.steps.join(', ') || '–'}), Auflösung ${r.scale}`);
  // Eintrag im Protokoll, ab dem die Menschen wieder da sind, und erste Erhöhung der Auflösung über 100 % nach dem Abbau
  const iMensch = r.log.findIndex(l => /wieder: (weniger Menschen|Menschen-Sichtweite)/.test(l));
  const iAbbau = r.log.findIndex(l => /→ (Animationen|Menschen|weniger)/.test(l));
  const iUeber100 = r.log.findIndex((l, i) => i > iAbbau && +(/→ Auflösung (\d+) %/.exec(l)?.[1] ?? 0) > 100);
  check('Menschen kommen vor der Überschärfe (>100 %) zurück', iMensch >= 0 && (iUeber100 < 0 || iMensch < iUeber100), `„wieder Menschen“ bei Eintrag ${iMensch}, erste Auflösung über 100 % bei ${iUeber100}`);
  void st;
}
// 4. Leistungstest-Ergebnis zählt (echte Messung S20 FE, 15.12.2026): 57 FPS Ø, 5 %-Wert 51, kein Abbau – aber die Auflösung
//    war am Ende noch nicht ganz oben. Vorher: kein Aufstieg, und das weiterlaufende Spiel hinter der Ergebnisseite
//    überschrieb die Messung später mit schlechteren Werten → Handy blieb auf „low“.
{
  const { pm } = neu({ gpu: 'Adreno (TM) 650', tier: 'low', fps: 59, scale: 0.88 }); lauf(pm, 45, 57);
  pm.benchDone(57, 51);
  const nachTest = JSON.parse(mem.get('letz-perf-v1'));
  lauf(pm, 60, 20); pm.save(); // danach: Ergebnisseite offen, Telefon heiß / im Hintergrund – darf nichts mehr lernen
  const spaeter = JSON.parse(mem.get('letz-perf-v1'));
  check('Leistungstest mit viel Reserve: nächster Start eine Stufe höher', nachTest.tier === 'mid', `gespeichert ${nachTest.tier}`);
  check('Nach dem Leistungstest wird nichts mehr überschrieben', spaeter.tier === 'mid' && spaeter.fps >= 50, `später gespeichert ${spaeter.tier}, ${spaeter.fps.toFixed(0)} FPS`);
}
// 5. Auflösung wird relativ gelernt: hochkant gelernt, quer gestartet (andere Höchstgrenze) → gleicher Anteil, nicht derselbe Absolutwert
{
  const { pm } = neu(); lauf(pm, 30, 59); pm.save(); const hoch = pm.report(), g = JSON.parse(mem.get('letz-perf-v1'));
  check('Auflösung wird als Anteil der Höchstgrenze gespeichert', typeof g.rel === 'number' && Math.abs(g.rel - hoch.scale / hoch.maxScale) < 0.02, `rel ${g.rel}, Auflösung ${hoch.scale}/${hoch.maxScale}`);
}
console.log(fail ? `\n${fail} Fehler` : '\nRegler-Prüfungen bestanden.');
process.exit(fail ? 1 : 0);
