// Shader-Prüfung (Team Optik): übersetzt die eigenen Erweiterungen (Oberfläche, Wind, Flutlicht, Himmel) in WGSL und GLSL.
// Aufruf über tools/tests/shadercheck.mjs – Ergebnis in window.__check.
import { Engine, WebGPUEngine, Scene, FreeCamera, Vector3, DirectionalLight, MeshBuilder, PBRMaterial, Color3, Logger } from '@babylonjs/core';
import { SurfacePlugin, WindPlugin, FX } from '../../../src/fx/surface';
import { FloodPlugin } from '../../../src/fx/look';
import { Sky } from '../../../src/fx/sky';
const W = window as unknown as { __check?: unknown };
(async () => {
  const errors: string[] = [];
  const origErr = console.error; console.error = (...a: unknown[]) => { errors.push(a.map(String).join(' ').slice(0, 400)); origErr(...a); };
  Logger.OnNewCacheEntry = (e: string) => { if (/error/i.test(e)) errors.push(e.slice(0, 400)); };
  const canvas = document.getElementById('c') as HTMLCanvasElement, gpu = new URLSearchParams(location.search).has('webgpu');
  let engine: Engine | WebGPUEngine;
  if (gpu) { const e = new WebGPUEngine(canvas); await e.initAsync(); engine = e; } else engine = new Engine(canvas, false);
  const scene = new Scene(engine); scene.useRightHandedSystem = true;
  const cam = new FreeCamera('k', new Vector3(0, 3, 8), scene); cam.setTarget(Vector3.Zero());
  new DirectionalLight('s', new Vector3(-0.5, -1, -0.3), scene);
  const mats: PBRMaterial[] = [];
  const mk = (n: string) => { const m = new PBRMaterial(n, scene); m.albedoColor = new Color3(0.5, 0.5, 0.5); m.roughness = 0.8; mats.push(m); return m; };
  const g = MeshBuilder.CreateGround('g', { width: 10, height: 10 }, scene); const gm = mk('boden'); new SurfacePlugin(gm, 0, true, true); g.material = gm;
  const w = MeshBuilder.CreateBox('w', { size: 2 }, scene); w.position.y = 1; const wm = mk('wand'); new SurfacePlugin(wm, 2, true, false); new FloodPlugin(wm).strength = 1; w.material = wm;
  const t = MeshBuilder.CreateSphere('t', { diameter: 2 }, scene); t.position.set(3, 2, 0); const tm = mk('laub'); new SurfacePlugin(tm, 1, true, false); new WindPlugin(tm, 1, 0.5); t.material = tm;
  const ctl = MeshBuilder.CreateBox('ctl', { size: 1 }, scene); ctl.position.x = -3; ctl.material = mk('kontrolle');
  const meshesOf = (m: PBRMaterial) => [g, w, t, ctl].find(x => x.material === m)!;
  const sky = new Sky(scene, cam, 3);
  FX.wet = 1; FX.puddle = 1; FX.rain = 1;
  for (let i = 0; i < 40 && !mats.every(m => m.isReady(meshesOf(m))); i++) { scene.render(); await new Promise(r => setTimeout(r, 250)); }
  const meshes = [g, w, t, ctl];
  const comp = mats.map(m => { const sm = meshes.find(x => x.material === m)!.subMeshes[0]; const e = sm.effect; return e ? (e.getCompilationError() || (e.isReady() ? '' : 'nicht bereit')) : 'kein Effekt'; });
  W.__check = { backend: gpu ? 'WebGPU' : 'WebGL2', ready: [...meshes.map(m => m.material!.isReady(m)), sky.mat.isReady(sky.mesh)], comp, errors };
})().catch(e => { W.__check = { backend: '?', ready: [], errors: ['Abbruch: ' + (e?.message || e)] }; });
