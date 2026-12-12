// Schnelltest: Spiel starten, Bildschirmfotos aus mehreren Blickwinkeln, Konsolenfehler sammeln.
// node tests/shot.mjs [url] [ausgabeordner]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://127.0.0.1:4173/?auto&neu&q=high';
const out = process.argv[3] || '/tmp/claude-0/s/631064915037/scratchpad/shots';
import fs from 'node:fs'; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1000, height: 600 } });
const errs = [];
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); if (/\[Welt\]|\[Faarwen\]/.test(m.text())) console.log(m.text()); });
p.on('pageerror', e => errs.push('pageerror: ' + e.message));
await p.goto(url);
await p.waitForFunction(() => window.__faarwen, null, { timeout: 120000 });
await p.waitForTimeout(3000);
const views = JSON.parse(process.env.VIEWS || '[["start",128,-22,0,0.3]]');
for (const [name, x, z, yaw, pitch, time] of views) {
  await p.evaluate(([x, z, yaw, pitch, time]) => { const f = window.__faarwen; f.player.c.x = x; f.player.c.z = z; f.player.c.y = 50; f.player.yaw = yaw; f.player.pitch = pitch; if (time !== undefined) f.save.time = time; }, [x, z, yaw, pitch, time]);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `${out}/${name}.png` });
  console.log('Bild', name);
}
console.log('FPS', await p.evaluate(() => window.__faarwen.engine.getFps().toFixed(1)));
console.log(errs.slice(0, 15).join('\n'));
await b.close();
