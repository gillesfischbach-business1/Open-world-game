/*
 * Mess-Sonde für den S20-FE-Simulator (wird per Playwright `addInitScript` VOR dem Spiel geladen).
 * 1. Gibt sich als S20 FE aus: Grafikchip-Name, Speicher, Kerne, „mobil“ (Werte aus window.__SIM_PROFIL).
 * 2. Virtuelle Zeit: jedes Bild dauert für das Spiel genau 1/60 s. So regelt der Leistungs-Manager
 *    nicht wegen der (langsamen) Software-Grafik herunter, und alle Läufe sind vergleichbar.
 * 3. Zählt pro Bild jede Zeichenanweisung an die Grafikkarte: Anzahl, Eckpunkte, Ziel (Bild/Schatten/
 *    Nachbearbeitung), Zielgröße in Pixeln, Shader-Programm, zugehöriges Babylon-Mesh.
 * 4. Auf Wunsch (`__sim.timeDraws = true`): misst die Software-Grafik-Zeit JEDER Zeichenanweisung
 *    (gl.finish davor und danach). Das zeigt, wie teuer Pixel-Shader, Abdeckung und Überzeichnung wirklich sind.
 * Ergebnisse: window.__sim.frames (letzte Bilder), window.__sim.programs (Shader-Kennzahlen).
 * Nur für Tests – das Spiel selbst enthält nichts davon.
 */
(() => {
  const P = window.__SIM_PROFIL || {};
  const realNow = performance.now.bind(performance);
  const sim = window.__sim = {
    virtual: true, step: 1000 / 60, vt: 0, frames: [], keep: 8, timeDraws: false, cur: null, frame: null,
    programs: new Map(), progId: 0, texBytes: 0, bufBytes: 0, realNow,
  };

  // ---------- 1. Gerät vortäuschen ----------
  const def = (o, k, v) => { try { Object.defineProperty(o, k, { get: () => v, configurable: true }); } catch { /* egal */ } };
  if (P.deviceMemory) def(Navigator.prototype, 'deviceMemory', P.deviceMemory);
  if (P.cores) def(Navigator.prototype, 'hardwareConcurrency', P.cores);
  if (P.isMobile) def(Navigator.prototype, 'userAgentData', { mobile: true, platform: 'Android', brands: [] });
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C || !P.gpu) continue;
    const gp = C.prototype.getParameter;
    C.prototype.getParameter = function (p) { if (p === 0x9246) return P.gpu; if (p === 0x9245) return P.vendor || 'Qualcomm'; return gp.call(this, p); };
  }

  // ---------- 2. virtuelle Zeit ----------
  let base = null;
  performance.now = () => (sim.virtual && base !== null) ? base + sim.vt + (realNow() - sim.frameReal) * 0.001 : realNow();
  sim.frameReal = realNow();
  const raf = window.requestAnimationFrame.bind(window);
  // Mehrere rAF-Rückrufe im selben Browser-Bild (gleicher Zeitstempel) bilden EIN Spiel-Bild
  let lastTs = -1;
  const fertig = () => {
    const f = sim.frame; if (!f) return;
    const g = sim.gl; if (g && sim.syncFrames) { const t1 = realNow(); g.finish(); f.gpuMs = realNow() - t1; }
    f.passes = [...f.passes.values()];
    sim.frames.push(f); if (sim.frames.length > sim.keep) sim.frames.shift();
  };
  window.requestAnimationFrame = cb => raf(ts => {
    if (base === null) base = realNow();
    if (ts !== lastTs) {
      lastTs = ts; fertig();
      sim.vt += sim.step; sim.frameReal = realNow();
      sim.frame = { t: sim.vt, draws: 0, verts: 0, inst: 0, clears: 0, fbSwitch: 0, passes: new Map(), list: [], jsMs: 0, gpuMs: 0, timed: sim.timeDraws };
    }
    const f = sim.frame, t0 = realNow();
    try { cb(base + sim.vt); } finally { f.jsMs += realNow() - t0; }
  });

  // ---------- 3./4. Zeichenanweisungen zählen ----------
  const G = window.WebGL2RenderingContext; if (!G) return;
  const pr = G.prototype, wrap = (name, fn) => { const o = pr[name]; pr[name] = function (...a) { return fn.call(this, o, a); }; };
  const shaderSrc = new WeakMap(), progInfo = new WeakMap();
  let curProg = null, curFb = null, vw = 0, vh = 0;
  wrap('shaderSource', function (o, a) { shaderSrc.set(a[0], a[1]); return o.apply(this, a); });
  wrap('attachShader', function (o, a) {
    let info = progInfo.get(a[0]); if (!info) { info = { id: ++sim.progId, vs: '', fs: '' }; progInfo.set(a[0], info); }
    const src = shaderSrc.get(a[1]) || ''; if (/gl_FragColor|out\s+vec4\s+\w+\s*;|glFragColor/.test(src) && !/gl_Position\s*=/.test(src)) info.fs = src; else info.vs = src;
    return o.apply(this, a);
  });
  wrap('linkProgram', function (o, a) { const info = progInfo.get(a[0]); if (info && !sim.programs.has(info.id)) sim.programs.set(info.id, info); return o.apply(this, a); });
  wrap('useProgram', function (o, a) { curProg = a[0] ? progInfo.get(a[0]) : null; return o.apply(this, a); });
  wrap('bindFramebuffer', function (o, a) { if (a[0] === 0x8D40 || a[0] === 0x8CA9) { if (curFb !== a[1]) { curFb = a[1]; sim.frame && sim.frame.fbSwitch++; } } return o.apply(this, a); });
  wrap('viewport', function (o, a) { vw = a[2]; vh = a[3]; return o.apply(this, a); });
  const fbIds = new WeakMap(); let fbN = 0; const fbId = fb => { if (!fb) return 0; let i = fbIds.get(fb); if (!i) { i = ++fbN; fbIds.set(fb, i); } return i; };
  // Warten, bis die Software-Grafik alles bisher Befohlene ausgeführt hat: 1 Pixel vom Bildschirm lesen
  // (gl.finish wartet in Chrome nicht zuverlässig). Lese-Ziel kurz auf den Bildschirm, dann zurück.
  const px = new Uint8Array(4), bindFb = pr.bindFramebuffer;
  const sync = gl => { bindFb.call(gl, 0x8CA8 /* READ_FRAMEBUFFER */, null); gl.readPixels(0, 0, 1, 1, 0x1908, 0x1401, px); bindFb.call(gl, 0x8CA8, curFb); };
  const record = (gl, o, a, count, inst, isClear) => {
    const f = sim.frame; sim.gl = gl;
    if (!f) return o.apply(gl, a);
    let ms = 0, r;
    if (f.timed) {
      if (f.syncMs === undefined) { sync(gl); let t9 = realNow(); for (let k = 0; k < 8; k++) sync(gl); f.syncMs = (realNow() - t9) / 8; } // Eigenkosten der Messung
      sync(gl); const t = realNow(); r = o.apply(gl, a); sync(gl); ms = Math.max(0, realNow() - t - f.syncMs);
    } else r = o.apply(gl, a);
    const key = fbId(curFb) + ':' + vw + 'x' + vh;
    let p = f.passes.get(key); if (!p) { p = { fb: fbId(curFb), w: vw, h: vh, draws: 0, verts: 0, clears: 0, ms: 0 }; f.passes.set(key, p); }
    if (isClear) { f.clears++; p.clears++; p.ms += ms; return r; }
    f.draws++; f.verts += count * inst; if (inst > 1) f.inst++;
    p.draws++; p.verts += count * inst; p.ms += ms;
    f.list.push({ m: sim.cur, p: curProg ? curProg.id : 0, fb: p.fb, w: vw, h: vh, n: count * inst, i: inst, ms: +ms.toFixed(3) });
    return r;
  };
  wrap('drawElements', function (o, a) { return record(this, o, a, a[1], 1); });
  wrap('drawArrays', function (o, a) { return record(this, o, a, a[2], 1); });
  wrap('drawElementsInstanced', function (o, a) { return record(this, o, a, a[1], a[4]); });
  wrap('drawArraysInstanced', function (o, a) { return record(this, o, a, a[2], a[3]); });
  wrap('drawRangeElements', function (o, a) { return record(this, o, a, a[3], 1); });
  wrap('clear', function (o, a) { return record(this, o, a, 0, 0, true); });
  // Speicher (grob): je Texturobjekt die Größe merken, beim Löschen abziehen
  const texOf = new WeakMap(), bound = {}; let unit = 0;
  const texSize = (w, h, fmt) => w * h * (fmt === 0x8C3A || fmt === 0x881A ? 8 : fmt === 0x8814 ? 16 : fmt === 0x8229 || fmt === 0x822D ? 2 : 4);
  const setTex = (target, bytes, add) => { const t = bound[unit + ':' + (target >= 0x8515 && target <= 0x851A ? 0x8513 : target)]; if (!t) return; const old = texOf.get(t) || 0; const nb = add ? old + bytes : bytes; texOf.set(t, nb); sim.texBytes += nb - old; };
  wrap('activeTexture', function (o, a) { unit = a[0]; return o.apply(this, a); });
  wrap('bindTexture', function (o, a) { bound[unit + ':' + a[0]] = a[1]; return o.apply(this, a); });
  wrap('deleteTexture', function (o, a) { sim.texBytes -= texOf.get(a[0]) || 0; texOf.delete(a[0]); return o.apply(this, a); });
  wrap('texStorage2D', function (o, a) { setTex(a[0], texSize(a[3], a[4], a[2]) * (a[1] > 1 ? 1.33 : 1) * (a[0] === 0x8513 ? 6 : 1), false); return o.apply(this, a); });
  wrap('texImage2D', function (o, a) { if (a[1] === 0) { const w = a.length >= 8 && typeof a[3] === 'number' ? a[3] : a[5] && a[5].width, h = a.length >= 8 && typeof a[4] === 'number' ? a[4] : a[5] && a[5].height; if (w && h) setTex(a[0], texSize(w, h, a[2]) * 1.33, a[0] >= 0x8515 && a[0] <= 0x851A); } return o.apply(this, a); });
  wrap('compressedTexImage2D', function (o, a) { if (a[1] === 0) setTex(a[0], ((a[6] && a[6].byteLength) || 0) * 1.33, false); return o.apply(this, a); });
  wrap('bufferData', function (o, a) { if (typeof a[1] === 'number') sim.bufBytes += a[1]; else if (a[1] && a[1].byteLength) sim.bufBytes += a[1].byteLength; return o.apply(this, a); });

  /** Babylon-Haken: welches Mesh zeichnet gerade? (nach dem Laden von außen aufrufen) */
  sim.hookBabylon = scene => {
    const mesh = scene.meshes.find(m => m.getClassName && m.getClassName() === 'Mesh');
    if (!mesh) return false;
    let proto = Object.getPrototypeOf(mesh); while (proto && !Object.prototype.hasOwnProperty.call(proto, '_processRendering')) proto = Object.getPrototypeOf(proto);
    if (!proto || proto.__simHooked) return !!proto;
    const orig = proto._processRendering; proto.__simHooked = true;
    proto._processRendering = function (...a) { const prev = sim.cur; sim.cur = this.name; try { return orig.apply(this, a); } finally { sim.cur = prev; } };
    return true;
  };
})();
