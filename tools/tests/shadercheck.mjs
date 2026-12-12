// Prüft die eigenen Shader-Erweiterungen (Team Optik) in WebGL2 und – falls der Browser es kann – WebGPU (WGSL).
// Aufruf: node tools/tests/shadercheck.mjs   (startet einen Vite-Entwicklungsserver auf einem freien Port)
import { createRequire } from 'node:module';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const req = createRequire(import.meta.url), { chromium } = req('playwright'), { createServer } = await import('vite');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const server = await createServer({ root: ROOT, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' }); await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/tools/tests/shader/index.html`;
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let fail = 0;
for (const q of ['webgl', 'webgpu']) {
  const page = await browser.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(url + '?' + q);
  const r = await page.waitForFunction(() => window.__check, null, { timeout: 180000, polling: 500 }).then(h => h.jsonValue()).catch(e => ({ backend: q, ready: [], errors: ['Zeitüberschreitung ' + e.message.slice(0, 80)] }));
  // Software-WebGPU verliert hier manchmal nach dem Übersetzen das Gerät – das ist kein Shader-Fehler
  const IGN = /WebGPU creation\/initialization|context restoration|adapter is null|device (was )?lost/i;
  r.errors = r.errors.filter(e => !IGN.test(e));
  const ok = r.ready.length === 5 && r.ready.every(Boolean) && !r.errors.length && !errs.length;
  if (!ok) fail++;
  console.log(`${ok ? '✅' : '❌'} Shader ${q}: Backend ${r.backend}, bereit ${JSON.stringify(r.ready)} ${JSON.stringify(r.comp || []).slice(0, 1500)}${r.errors.length || errs.length ? ' – ' + [...r.errors, ...errs].slice(0, 4).join(' | ') : ''}`);
  await page.close();
}
await browser.close(); await server.close();
process.exit(fail ? 1 : 0);
