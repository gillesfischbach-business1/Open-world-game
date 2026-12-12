// Spieltest: baut nicht neu, startet die Vorschau (dist/), spielt den Prolog durch und prüft Kernfunktionen.
// Aufruf: npm run build && npm test
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import net from 'node:net';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 4179;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { stdio: 'ignore' });
const stop = () => { try { server.kill(); } catch { /* egal */ } };
let ok = 0, fail = 0;
const check = (name, cond, info = '') => { if (cond) { ok++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, info); } };

try {
  // warten, bis der Server antwortet
  const up = () => new Promise(r => { const s = net.connect(PORT, '127.0.0.1', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise(r => setTimeout(r, 500));
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 900, height: 500 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${PORT}/?auto&neu&q=low`);
  await p.waitForFunction(() => window.__faarwen, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  console.log('Faarwen-Spieltest');

  const tp = (x, z) => p.evaluate(([x, z]) => { const f = window.__faarwen; f.player.c.x = x; f.player.c.z = z; f.player.c.y = 40; }, [x, z]);
  const talkTo = async id => {
    await p.evaluate(id => { const f = window.__faarwen; const n = f.npcs.get(id).c; f.player.c.x = n.x + 1.5; f.player.c.z = n.z; f.talk(id); }, id);
    for (let i = 0; i < 20; i++) { await p.waitForTimeout(150); const open = await p.evaluate(() => { const h = window.__faarwen.hud; if (h.dialogOpen) h.dlgNext?.(); return h.dialogOpen; }); if (!open) break; }
    await p.waitForTimeout(200);
  };
  const quest = id => p.evaluate(id => window.__faarwen.save.quests[id] ?? null, id);

  // 1) Prolog: mit Ama sprechen
  await talkTo('ama');
  check('Prolog startet bei Ama', (await quest('prolog'))?.step === 1, JSON.stringify(await quest('prolog')));

  // 2) Blauen Tropfen hinter dem Brunnen einsammeln
  { const d = await p.evaluate(() => { const x = window.__faarwen.pickups.list.find(q => q.tag === 'start-tropfen'); return x ? [x.x, x.z] : [124, 19]; }); await tp(d[0], d[1]); } await p.waitForTimeout(2500);
  check('Blauer Tropfen eingesammelt', (await p.evaluate(() => window.__faarwen.save.unlocked)).includes('blau'));
  check('Prolog Schritt 3', (await quest('prolog'))?.step === 2);

  // 3) Zurück zu Ama → Prolog fertig
  await talkTo('ama');
  check('Prolog abgeschlossen', (await quest('prolog'))?.done === true);

  // 4) Farbpuls kostet Energie
  const e0 = await p.evaluate(() => { const f = window.__faarwen; f.save.sel = 'blau'; return f.save.energy.blau; });
  await p.evaluate(() => window.__faarwen.act('pulse'));
  const e1 = await p.evaluate(() => window.__faarwen.save.energy.blau);
  check('Blauer Puls verbraucht Energie', e1 < e0, `${e0} → ${e1}`);

  // 5) Ins eigene Auto steigen und fahren
  await p.evaluate(() => { const f = window.__faarwen; f.player.c.x = f.myCar.x + 2; f.player.c.z = f.myCar.z; });
  await p.waitForTimeout(300);
  await p.evaluate(() => window.__faarwen.act('car'));
  check('Einsteigen ins Auto', await p.evaluate(() => !!window.__faarwen.player.car));
  await p.evaluate(() => window.__faarwen.act('car'));
  check('Aussteigen', await p.evaluate(() => !window.__faarwen.player.car));

  // 6) Laden öffnet sich
  await p.evaluate(() => { const f = window.__faarwen; const id = [...f.npcs.named].find(n => n.shop)?.id; if (id) f.talk(id); });
  await p.waitForTimeout(400);
  check('Laden öffnet sich', await p.evaluate(() => window.__faarwen.hud.panelOpen));
  await p.evaluate(() => window.__faarwen.act('menu'));

  // 7) Menü und Karte
  await p.evaluate(() => window.__faarwen.act('map')); await p.waitForTimeout(300);
  check('Karte öffnet sich', await p.evaluate(() => window.__faarwen.hud.panelOpen));
  await p.evaluate(() => window.__faarwen.act('map'));

  // 8) Spielstand wird gespeichert
  await p.waitForTimeout(6500);
  check('Spielstand gespeichert', await p.evaluate(() => !!localStorage.getItem('faarwen-save-v1')));

  check('Keine Fehler in der Konsole', errs.length === 0, errs.slice(0, 5).join(' | '));
  await b.close();
} catch (e) { fail++; console.log('  ✗ Testlauf abgebrochen:', e.message); }
finally { stop(); }
console.log(`\n${ok} bestanden, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
