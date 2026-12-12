// Bildschirmfotos der Blëtz-Vorschau (Entwicklung): node tools/people/bletz_fotos.mjs <Basis-URL> <Ausgabeordner> [ansicht:query ...]
// Beispiel: node tools/people/bletz_fotos.mjs http://127.0.0.1:5199 out hinten vorne seite "lauf:ansicht=seite&gang=3&t=0.6"
import { createRequire } from 'node:module';
import path from 'node:path'; import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [base, out, ...list] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const size = process.env.GROESSE ? process.env.GROESSE.split('x').map(Number) : [900, 700];
for (const item of list) {
  const [name, query] = item.includes(':') ? item.split(/:(.*)/s) : [item, 'ansicht=' + item];
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  page.on('console', m => { if (m.type() === 'error') console.log('Konsole:', m.text().slice(0, 200)); });
  page.on('pageerror', e => console.log('Seitenfehler:', e.message));
  await page.goto(`${base}/tools/people/bletz-vorschau.html?${query}`);
  await page.waitForFunction(() => window.__fertig, null, { timeout: 120000 });
  const st = await page.evaluate(() => window.__stats);
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log(name, JSON.stringify(st)); await page.close();
}
await browser.close();
