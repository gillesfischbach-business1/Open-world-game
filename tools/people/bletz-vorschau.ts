// Vorschau für Blëtz (nur Entwicklung): npx vite → /tools/people/bletz-vorschau.html?ansicht=hinten|seite|vorne|spiel|nah&gang=0..8&t=Sekunden
// Licht wie im Spiel (Himmels-Panorama, Sonne, Filmkurve). window.__fertig = true, sobald das Bild steht.
import { Engine, Scene, ArcRotateCamera, Vector3, Color4, Color3, DirectionalLight, HemisphericLight, CubeTexture, MeshBuilder, PBRMaterial, DefaultRenderingPipeline, ImageProcessingConfiguration, ShadowGenerator } from '@babylonjs/core';
import { Bletz } from '../../src/player/bletz';

const q = new URLSearchParams(location.search);
const engine = new Engine(document.getElementById('c') as HTMLCanvasElement, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine); scene.clearColor = new Color4(0.62, 0.72, 0.84, 1);
scene.environmentTexture = CubeTexture.CreateFromPrefilteredData('/assets/hdri/sky_1k.env', scene); scene.environmentIntensity = 0.85;
const hemi = new HemisphericLight('h', new Vector3(0, 1, 0), scene); hemi.intensity = 0.3; hemi.groundColor = new Color3(0.32, 0.31, 0.28);
const sun = new DirectionalLight('s', new Vector3(-0.5, -0.8, 0.35).normalize(), scene); sun.intensity = 4; sun.diffuse = new Color3(1, 0.95, 0.88); sun.position = new Vector3(5, 10, -5);
const ground = MeshBuilder.CreateGround('g', { width: 30, height: 30 }, scene); const gm = new PBRMaterial('gm', scene); gm.albedoColor = new Color3(0.42, 0.42, 0.44); gm.roughness = 0.9; ground.material = gm; ground.receiveShadows = true;
const t0 = performance.now();
const b = new Bletz(scene, q.has('licht'));
(window as any).__stats = { ...b.stats, ms: performance.now() - t0 };
const sg = new ShadowGenerator(1024, sun); sg.usePercentageCloserFiltering = true; for (const m of b.meshes) sg.addShadowCaster(m);
const views: Record<string, [number, number, number, number]> = { // alpha, beta, radius, Zielhöhe
  hinten: [-Math.PI / 2, 1.2, 3.2, 0.7], seite: [0, 1.4, 3.2, 0.7], vorne: [Math.PI / 2, 1.38, 2.8, 0.75], schraeg: [Math.PI / 4, 1.25, 3, 0.7], oben: [-Math.PI / 2, 0.25, 3.2, 0.7], auge: [Math.PI / 2 - 0.3, 1.45, 0.55, 1.07],
  spiel: [-Math.PI / 2, 1.08, 6.2, 1.0], nah: [Math.PI / 2 - 0.25, 1.35, 1.4, 1.0], hinten_schraeg: [-Math.PI * 0.7, 1.15, 3.2, 0.7],
};
const v = views[q.get('ansicht') ?? 'schraeg'];
const cam = new ArcRotateCamera('k', v[0], v[1], v[2], new Vector3(0, v[3], q.get('ansicht') === 'nah' ? 0.5 : q.get('ansicht') === 'auge' ? 0.62 : -0.1), scene); cam.fov = 0.8; cam.minZ = 0.05;
const p = new DefaultRenderingPipeline('p', true, scene, [cam]); p.fxaaEnabled = true; p.imageProcessingEnabled = true;
p.imageProcessing.toneMappingEnabled = true; p.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES; p.imageProcessing.contrast = 1.08;
p.bloomEnabled = q.has('bloom'); p.bloomThreshold = 0.9; p.bloomWeight = 0.22; p.bloomKernel = 64; p.bloomScale = 0.5;
const speed = +(q.get('gang') ?? 0), T = +(q.get('t') ?? 0.4), charge = +(q.get('laden') ?? 0), down = +(q.get('um') ?? 0), air = q.has('luft');
// feste Zeitschritte bis T, dann Bild
let t = 0; const step = 1 / 60;
while (t < T) { b.animate(step, speed, !air, { vy: air ? 3 : 0, charge, down }); t += step; }
let frames = 0;
engine.runRenderLoop(() => { scene.render(); if (++frames === 8) (window as any).__fertig = true; });
