import { Engine, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';


/**
 * Startet die Grafik: WebGPU, wenn der Browser es kann (schneller, moderner),
 * sonst automatisch WebGL2. Handys nehmen immer WebGL2 (schneller). ?webgl / ?webgpu erzwingen eine Schnittstelle.
 */
export async function createEngine(canvas: HTMLCanvasElement, antialias: boolean): Promise<{ engine: AbstractEngine; backend: string }> {
  const q = new URLSearchParams(location.search);
  let pref: string | null = null, lost = false; try { pref = localStorage.getItem('letz-backend'); lost = sessionStorage.getItem('letz-gpu-verloren') === '1'; } catch { /* egal */ }
  // Handys: WebGL2 ist dort (gemessen: Galaxy S20 FE, Adreno 650) doppelt so schnell wie WebGPU
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const forceGL = q.has('webgl') || (lost && !q.has('webgpu')) || (pref === 'gl' && !q.has('webgpu')) || (mobile && pref !== 'gpu' && !q.has('webgpu'));
  if (!forceGL && (await WebGPUEngine.IsSupportedAsync)) {
    try {
      const engine = new WebGPUEngine(canvas, { antialias, adaptToDeviceRatio: false, powerPreference: 'high-performance' });
      await engine.initAsync();
      // Grafiktreiber verliert das WebGPU-Gerät (Absturz/Speicher): einmal neu laden, für diese Sitzung mit WebGL2
      engine.onContextLostObservable.addOnce(() => {
        if (q.has('webgpu')) return;
        try { sessionStorage.setItem('letz-gpu-verloren', '1'); } catch { /* egal */ }
        console.warn('WebGPU-Gerät verloren – starte mit WebGL2 neu'); location.reload();
      });
      return { engine, backend: 'WebGPU' };
    } catch (e) {
      console.warn('WebGPU nicht verfügbar, nehme WebGL2', e);
    }
  }
  const engine = new Engine(canvas, antialias, { stencil: true, powerPreference: 'high-performance' }, false);
  return { engine, backend: 'WebGL2' };
}
