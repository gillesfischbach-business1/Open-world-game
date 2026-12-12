/**
 * Oberfläche (HTML über dem 3D-Bild). Alles liegt in #hud, damit der Cloud-Betrieb es 1:1 spiegeln kann.
 */
import { COLORS, COLOR_ORDER, type ColorId } from '../game/colors';
import { ITEMS, SHOPS, type Save } from '../game/state';
import { QUESTS, questById } from '../game/quests';
import { DISTRICTS, ROADS, riverX, WORLD, RIVER_W } from '../world/layout';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const el = (tag: string, cls: string, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

export interface MapMark { x: number; z: number; col: string; big?: boolean }

export class Hud {
  root: HTMLElement; private top: HTMLElement; private tracker: HTMLElement; private toasts: HTMLElement; private wheel: HTMLElement; private act: HTMLElement;
  private dlg: HTMLElement; private panel: HTMLElement; private map: HTMLCanvasElement; private mapBase: HTMLCanvasElement; private bubbles: HTMLElement; private timer: HTMLElement;
  private btns: HTMLElement; private touch = false; private closedAt = 0; onJump: (down: boolean) => void = () => {}; onAction: (a: string) => void = () => {}; onSelect: (c: ColorId) => void = () => {}; dialogOpen = false; panelOpen = false;
  constructor(touch: boolean) {
    this.root = document.getElementById('hud')!;
    this.top = this.root.appendChild(el('div', 'top'));
    this.tracker = this.root.appendChild(el('div', 'tracker'));
    this.timer = this.root.appendChild(el('div', 'timer'));
    this.toasts = this.root.appendChild(el('div', 'toasts'));
    this.bubbles = this.root.appendChild(el('div', 'bubbles'));
    this.map = this.root.appendChild(el('canvas', 'map')) as HTMLCanvasElement; this.map.width = this.map.height = 150;
    // pointerdown + Sperrzeit: sonst öffnet das Schließen eines Fensters über der Karte gleich die Karte
    this.map.addEventListener('pointerdown', e => { e.preventDefault(); if (performance.now() - this.closedAt > 350 && !this.panelOpen) this.onAction('map'); });
    this.mapBase = document.createElement('canvas'); this.mapBase.width = this.mapBase.height = 320; this.drawBase([]);
    this.wheel = this.root.appendChild(el('div', 'wheel'));
    this.act = this.root.appendChild(el('div', 'act'));
    this.btns = this.root.appendChild(el('div', 'btns' + (touch ? ' touch' : '')));
    this.btns.innerHTML = `<button data-a="interact" class="b-e">E</button><button data-a="pulse" class="b-p">PULS</button><button data-a="jump" class="b-j">⤒</button><button data-a="car" class="b-c">🚗</button><button data-a="menu" class="b-m">☰</button><button data-a="photo" class="b-f" title="Fotomodus (P)">📷</button>`;
    this.btns.addEventListener('pointerdown', e => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return; e.preventDefault();
      if (b.dataset.a === 'jump') { b.setPointerCapture?.(e.pointerId); this.onJump(true); if (this.dialogOpen) this.dlgNext?.(); return; }
      this.onAction(b.dataset.a!);
    });
    // Sprung-Knopf: halten = gleiten
    const up = (e: PointerEvent) => { if ((e.target as HTMLElement).closest?.('button')?.dataset.a === 'jump') this.onJump(false); };
    this.btns.addEventListener('pointerup', up); this.btns.addEventListener('pointercancel', up); this.btns.addEventListener('lostpointercapture', up);
    this.touch = touch;
    this.dlg = this.root.appendChild(el('div', 'dlg hidden'));
    this.panel = this.root.appendChild(el('div', 'panel hidden'));
    this.wheel.addEventListener('pointerdown', e => { const b = (e.target as HTMLElement).closest('button'); if (b?.dataset.c) { e.preventDefault(); this.onSelect(b.dataset.c as ColorId); } });
  }

  setTop(s: Save, time: number, district: string, districtCol: string, bunt: boolean) {
    const h = Math.floor(time * 24), m = Math.floor((time * 24 - h) * 60);
    this.top.innerHTML = `<span class="lux">◈ ${s.lux} Lux</span><span class="clock">${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}</span>
      <span class="dist" style="--c:${districtCol}">${esc(district)} <i>${bunt ? 'bunt' : 'grau'}</i></span><span class="prog">${s.restored.length}/6 Farben</span>`;
  }
  setWheel(s: Save) {
    this.wheel.innerHTML = COLOR_ORDER.map((c, i) => {
      const on = s.unlocked.includes(c), e = Math.round(s.energy[c]);
      return `<button data-c="${c}" class="${s.sel === c ? 'sel' : ''} ${on ? '' : 'off'}" style="--c:${COLORS[c].hex};--e:${e}%" title="${COLORS[c].name}"><b>${i + 1}</b></button>`;
    }).join('') + `<span class="wname" style="color:${COLORS[s.sel].hex}">${COLORS[s.sel].name}: ${esc(COLORS[s.sel].gift)}</span>`;
  }
  private lastAct: string | null = '';
  setAction(label: string | null) {
    if (label === this.lastAct) return; this.lastAct = label;
    // am Handy steht die Aktion direkt auf dem E-Knopf (der pulsiert), am PC als Hinweis mit Taste
    this.act.innerHTML = label && !this.touch ? `<kbd>E</kbd> ${esc(label)}` : ''; this.act.style.display = label && !this.touch ? '' : 'none';
    const e = this.btns.querySelector('.b-e') as HTMLElement;
    e.innerHTML = label && this.touch ? `<small>${esc(label.length > 16 ? label.slice(0, 15) + '…' : label)}</small>` : 'E'; e.classList.toggle('can', !!label);
  }
  setTracker(title: string | null, hint: string, dist: number | null, arrow: number | null, col: string) {
    if (!title) { this.tracker.innerHTML = ''; return; }
    this.tracker.innerHTML = `<div class="tt" style="--c:${col}">${esc(title)}</div><div class="th">${esc(hint)}${dist !== null ? ` <span class="td">${dist < 1000 ? Math.round(dist) + ' m' : ''}${arrow !== null ? ` <i style="transform:rotate(${arrow}rad)">➤</i>` : ''}</span>` : ''}</div>`;
  }
  setTimer(sec: number | null) { this.timer.textContent = sec === null ? '' : `⏱ ${Math.ceil(sec)} s`; this.timer.style.display = sec === null ? 'none' : ''; }
  toast(msg: string, col = '#ffffff', ms = 3200) {
    // höchstens zwei Meldungen gleichzeitig – die älteste weicht
    while (this.toasts.children.length >= 2) this.toasts.firstElementChild!.remove();
    const t = this.toasts.appendChild(el('div', 'toast', esc(msg))); t.style.setProperty('--c', col);
    setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + 600);
  }
  banner(title: string, sub: string, col: string) {
    const b = this.root.appendChild(el('div', 'banner', `<div class="bt">${esc(title)}</div><div class="bs">${esc(sub)}</div>`)); b.style.setProperty('--c', col);
    setTimeout(() => b.classList.add('out'), 4200); setTimeout(() => b.remove(), 5200);
  }

  // ---------------- Gespräch ----------------
  /** zeigt Sätze nacheinander; am Ende optional Auswahl. Gibt Index der Auswahl zurück (oder -1) */
  dialog(name: string, role: string, lines: string[], options: string[] = [], col = '#ffffff'): Promise<number> {
    this.dialogOpen = true; let i = 0, shown = 0, tick = 0;
    return new Promise(res => {
      const textEl = () => this.dlg.querySelector('.dt') as HTMLElement | null;
      const show = () => {
        const last = i >= lines.length - 1; shown = 0;
        this.dlg.className = 'dlg'; this.dlg.style.setProperty('--c', col);
        this.dlg.innerHTML = `<div class="pf">${esc(name.trim()[0] ?? '?')}</div><div class="dn">${esc(name)} <small>${esc(role)}</small></div><div class="dt"></div>
          <div class="do">${last && options.length ? options.map((o, k) => `<button data-k="${k}">${esc(o)}</button>`).join('') : `<button data-k="next">${last ? 'Tschüss' : 'Weiter ▸'}</button>`}</div>`;
        clearInterval(tick);
        // Text erscheint Zeichen für Zeichen (~45/s); Tippen zeigt alles
        tick = window.setInterval(() => { const t = textEl(), full = lines[i] ?? ''; shown = Math.min(full.length, shown + 1); if (t) t.textContent = full.slice(0, shown); if (shown >= full.length) clearInterval(tick); }, 22);
      };
      const advance = () => {
        const full = lines[i] ?? '';
        if (shown < full.length) { shown = full.length; clearInterval(tick); const t = textEl(); if (t) t.textContent = full; return; }
        if (i < lines.length - 1) { i++; show(); } else if (!options.length) close(-1);
      };
      const onDown = (e: Event) => {
        e.preventDefault();
        const b = (e.target as HTMLElement).closest('button');
        if (b && b.dataset.k !== 'next' && shown >= (lines[i] ?? '').length) { close(+b.dataset.k!); return; }
        advance();   // überall im Feld tippen blättert weiter
      };
      const close = (k: number) => { clearInterval(tick); this.dlg.removeEventListener('pointerdown', onDown); this.dlgNext = null; this.dlg.className = 'dlg hidden'; this.dialogOpen = false; res(k); };
      this.dlgNext = advance;
      this.dlg.addEventListener('pointerdown', onDown); show();
    });
  }
  dlgNext: (() => void) | null = null;

  // ---------------- Auftrag erledigt ----------------
  reward(title: string, quest: string, outro: string, gain: string, lesson: string, col: string) {
    this.root.querySelector('.reward')?.remove();
    const r = this.root.appendChild(el('div', 'reward', `<div class="rt">${esc(title)}</div><div class="rq">${esc(quest)}</div><p>${esc(outro)}</p>
      <div class="rg">${esc(gain)}</div><div class="rl">💡 ${esc(lesson)}</div><small>Tippen zum Schließen</small>`));
    r.style.setProperty('--c', col);
    const close = () => { r.classList.add('out'); setTimeout(() => r.remove(), 400); };
    r.addEventListener('pointerdown', e => { e.preventDefault(); close(); }); setTimeout(close, 11000);
  }

  // ---------------- Fotomodus ----------------
  photo(filters: { name: string; col: string }[], cb: { filter: (i: number) => void; shoot: () => void; close: () => void }) {
    this.root.classList.add('photomode');
    const ui = this.root.appendChild(el('div', 'photoui'));
    ui.innerHTML = `<button class="px" data-p="close">✕</button><div class="ph-tip">Wischen/Maus = Blickwinkel · Mausrad = Abstand</div>
      <div class="pf-row">${filters.map((f, i) => `<button data-f="${i}" class="${i ? '' : 'sel'}" style="--c:${f.col}">${esc(f.name)}</button>`).join('')}</div>
      <button class="shutter" data-p="shoot" title="Foto aufnehmen"></button>`;
    ui.addEventListener('pointerdown', e => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return; e.preventDefault(); e.stopPropagation();
      if (b.dataset.f) { ui.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('sel', x === b)); cb.filter(+b.dataset.f); }
      if (b.dataset.p === 'shoot') { cb.shoot(); const fl = this.root.appendChild(el('div', 'pflash')); setTimeout(() => fl.remove(), 450); }
      if (b.dataset.p === 'close') { ui.remove(); this.root.classList.remove('photomode'); this.closedAt = performance.now(); cb.close(); }
    });
  }

  // ---------------- Laden ----------------
  shop(id: string, s: Save, price: (item: string) => number, buy: (item: string) => string | null) {
    const sh = SHOPS.find(x => x.id === id)!;
    const render = () => {
      this.panel.className = 'panel shop';
      this.panel.innerHTML = `<div class="ph"><b>${esc(sh.name)}</b> <small>${esc(sh.lux)}</small><span class="lux">◈ ${s.lux}</span><button data-x="close">✕</button></div>
        <p class="greet">„${esc(sh.greeting)}“</p><div class="items">${sh.items.map(it => {
          const d = ITEMS[it], own = d.kind === 'kleidung' && s.owned.includes(it) || d.id === 'schierm' && s.owned.includes('schierm');
          return `<div class="item" style="--c:${d.color ? COLORS[d.color].hex : '#ffffff'}"><span class="ic">${d.icon}</span><div><b>${esc(d.name)}</b><br><small>${esc(d.desc)}</small></div>
            <button data-buy="${it}" ${own ? 'disabled' : ''}>${own ? 'Besitzt du' : `◈ ${price(it)}`}</button></div>`;
        }).join('')}</div>`;
    };
    this.panelOpen = true; render();
    this.panel.onpointerdown = (e) => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return; e.preventDefault();
      if (b.dataset.x === 'close') return this.closePanel();
      if (b.dataset.buy) { const msg = buy(b.dataset.buy); if (msg) this.toast(msg, '#ffd93b'); render(); }
    };
  }

  // ---------------- Menü ----------------
  menu(tab: string, s: Save, act: { wear: (c: ColorId | 'weiss') => void; eat: (id: string) => void; track: (id: string) => void; setting: (k: string) => void; info: string }) {
    const tabs: [string, string][] = [['auftraege', 'Aufträge'], ['tasche', 'Tasche'], ['farben', 'Farbenlehre'], ['karte', 'Karte'], ['optionen', 'Optionen']];
    const render = () => {
      let body = '';
      if (tab === 'auftraege') {
        const avail = QUESTS.filter(q => (q.needs ?? []).every(n => s.quests[n]?.done));
        body = avail.map(q => {
          const st = s.quests[q.id], col = q.color === 'weiss' ? '#ffffff' : COLORS[q.color].hex, state = st?.done ? 'erledigt' : st ? `Schritt ${st.step + 1}/${q.steps.length}` : 'neu';
          return `<div class="q ${st?.done ? 'done' : ''} ${s.tracked === q.id ? 'tr' : ''}" style="--c:${col}"><b>${esc(q.title)}</b> <small>${q.main ? 'Hauptauftrag' : 'Nebenauftrag'} · ${state}</small>
            <p>${esc(st?.done ? q.outro : st ? (q.steps[st.step] as { hint: string }).hint : q.intro)}</p>${st?.done ? `<p class="lesson">💡 ${esc(q.lesson)}</p>` : `<button data-track="${q.id}">${s.tracked === q.id ? 'Wird verfolgt' : 'Verfolgen'}</button>`}</div>`;
        }).join('') + `<p class="note">Lieferaufträge: am blauen Brett am Platz der Farben (${s.jobs} erledigt).</p>`;
      } else if (tab === 'tasche') {
        const outfits = (['weiss', ...COLOR_ORDER] as (ColorId | 'weiss')[]).filter(c => c === 'weiss' || s.owned.includes('kleid-' + c));
        body = `<h3>Kleidung</h3><div class="outfits">${outfits.map(c => `<button data-wear="${c}" class="${s.outfit === c ? 'sel' : ''}" style="--c:${c === 'weiss' ? '#f2f2f6' : COLORS[c].hex}">${c === 'weiss' ? 'Weiß' : COLORS[c].name}</button>`).join('')}</div>
          <p class="note">${s.outfit === 'weiss' ? 'Weiß wirkt neutral. Kaufe farbige Kleidung in der Boutique (Platz) oder im Atelier (Altstadt).' : esc(COLORS[s.outfit].outfit)}</p>
          <h3>Gegenstände</h3><div class="inv">${Object.entries(s.inv).map(([k, n]) => { const d = ITEMS[k]; return d ? `<div class="item"><span class="ic">${d.icon}</span><div><b>${esc(d.name)} ×${n}</b><br><small>${esc(d.desc)}</small></div>${d.kind === 'essen' ? `<button data-eat="${k}">Essen (+${d.energy})</button>` : ''}</div>` : ''; }).join('') || '<p class="note">Noch leer.</p>'}</div>
          ${s.owned.includes('schierm') ? '<p class="note">🌂 Faarfschierm: im Sprung Springen gedrückt halten.</p>' : ''}`;
      } else if (tab === 'farben') {
        body = `<p class="note">Farben wirken auf Gefühle – im Leben wie im Spiel. Jede hat eine helle und eine schwierige Seite.</p>` + COLOR_ORDER.map(c => {
          const k = COLORS[c], known = s.unlocked.includes(c);
          return `<div class="lore" style="--c:${k.hex}"><b>${k.name}</b> <small>Luxemburgisch: ${k.lux}${s.restored.includes(c) ? ' · Viertel bunt ✓' : ''}</small>
            ${known ? `<p>☀ ${esc(k.gift)}<br>☁ ${esc(k.shadow)}</p><p><b>Puls:</b> ${esc(k.pulse)}</p><p><b>Als Kleidung:</b> ${esc(k.outfit)}</p><p><b>Thema im Viertel:</b> ${esc(k.theme)}</p>` : '<p>Sammle einen Farbtropfen dieser Farbe, um mehr zu erfahren.</p>'}</div>`;
        }).join('');
      } else if (tab === 'karte') {
        body = `<canvas class="bigmap" width="560" height="560"></canvas><div class="legend">${DISTRICTS.map(d => `<span style="--c:${d.id === 'weiss' ? '#ffffff' : COLORS[d.id].hex}">${esc(d.name)}</span>`).join('')}</div>`;
      } else {
        body = `<div class="opts"><button data-set="sound">Ton an/aus</button><button data-set="tier">Grafikstufe wechseln</button><button data-set="time">Tageszeit +3 h</button><button data-set="sens">Wisch-Empfindlichkeit</button><button data-set="inv">Blick hoch/runter umkehren</button><button data-set="full">Vollbild</button><button data-set="reset">Spielstand löschen</button></div><p class="note">${esc(act.info)}</p>
          <p class="note"><b>Steuerung PC:</b> WASD laufen · Maus ziehen = umsehen · Shift = rennen · Leertaste = springen/gleiten · E = sprechen/nehmen · Q = Farbpuls · 1–6 = Farbe · F = Auto · M = Karte · J = Aufträge · Tab = Menü<br>
          <b>Handy:</b> linke Hälfte = Joystick · rechte Hälfte wischen = umsehen · Knöpfe rechts.</p>`;
      }
      this.panel.className = 'panel menu';
      this.panel.innerHTML = `<div class="tabs">${tabs.map(([k, n]) => `<button data-tab="${k}" class="${k === tab ? 'sel' : ''}">${n}</button>`).join('')}<button data-x="close">✕</button></div><div class="pb">${body}</div>`;
      if (tab === 'karte') this.drawBig(this.panel.querySelector('canvas.bigmap') as HTMLCanvasElement);
    };
    this.panelOpen = true; render();
    this.panel.onpointerdown = (e) => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return; e.preventDefault();
      if (b.dataset.x) return this.closePanel();
      if (b.dataset.tab) tab = b.dataset.tab;
      if (b.dataset.wear) act.wear(b.dataset.wear as ColorId);
      if (b.dataset.eat) act.eat(b.dataset.eat);
      if (b.dataset.track) act.track(b.dataset.track);
      if (b.dataset.set) act.setting(b.dataset.set);
      render();
    };
  }
  onClose: (() => void) | null = null;
  closePanel() { this.closedAt = performance.now(); this.panel.className = 'panel hidden'; this.panel.innerHTML = ''; this.panelOpen = false; this.onClose?.(); }

  // ---------------- Karte ----------------
  private bigMarks: MapMark[] = []; private me = { x: 0, z: 0, yaw: 0 };
  drawBase(restored: ColorId[]) {
    const c = this.mapBase.getContext('2d')!, S = 320, k = S / (WORLD * 2), X = (x: number) => (x + WORLD) * k, Z = (z: number) => (WORLD - z) * k;
    const img = c.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = i / k - WORLD, z = WORLD - j / k; let best = DISTRICTS[0], bd = 1e9; for (const d of DISTRICTS) { const q = Math.hypot(x - d.x, z - d.z) / d.r; if (q < bd) { bd = q; best = d; } }
      const hx = best.id === 'weiss' ? '#e8e2d4' : COLORS[best.id].hex, on = best.id === 'weiss' || restored.includes(best.id as ColorId);
      let r = parseInt(hx.slice(1, 3), 16), g = parseInt(hx.slice(3, 5), 16), b = parseInt(hx.slice(5, 7), 16);
      if (!on) { const l = (r + g + b) / 3; r = g = b = l * 0.8 + 30; }
      r = r * 0.35 + 150; g = g * 0.35 + 150; b = b * 0.35 + 150;
      if (Math.abs(x - riverX(z)) < RIVER_W * 0.6) { r = 90; g = 170; b = 230; }
      const o = (j * S + i) * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const r of ROADS) { c.strokeStyle = r.kind === 'bruecke' ? '#8a7a6a' : '#ffffff'; c.lineWidth = r.kind === 'gasse' ? 2 : 3.5; c.beginPath(); r.pts.forEach(([x, z], i) => i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z))); c.stroke(); }
  }
  updateMap(px: number, pz: number, yaw: number, marks: MapMark[], camYaw = 0) {
    this.me = { x: px, z: pz, yaw }; this.bigMarks = marks;
    const c = this.map.getContext('2d')!, S = 150, k = 320 / (WORLD * 2), zoom = 2.2;
    c.save(); c.clearRect(0, 0, S, S); c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); c.clip();
    // Karte dreht mit der Kamera: oben = Blickrichtung
    c.translate(S / 2, S / 2); c.rotate(-camYaw); c.translate(-S / 2, -S / 2);
    const cx = (px + WORLD) * k, cz = (WORLD - pz) * k;
    c.drawImage(this.mapBase, cx - S / 2 / zoom, cz - S / 2 / zoom, S / zoom, S / zoom, 0, 0, S, S);
    for (const m of marks) {
      let mx = S / 2 + ((m.x + WORLD) * k - cx) * zoom, mz = S / 2 + ((WORLD - m.z) * k - cz) * zoom;
      const d = Math.hypot(mx - S / 2, mz - S / 2); if (d > S / 2 - 8) { mx = S / 2 + (mx - S / 2) / d * (S / 2 - 8); mz = S / 2 + (mz - S / 2) / d * (S / 2 - 8); }
      c.fillStyle = m.col; c.strokeStyle = '#1a1030'; c.lineWidth = 2; c.beginPath(); c.arc(mx, mz, m.big ? 6 : 3.5, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    c.fillStyle = '#1a1030'; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.fillText('N', S / 2, 15);
    c.translate(S / 2, S / 2); c.rotate(yaw); c.fillStyle = '#ff3d8b'; c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
  private drawBig(cv: HTMLCanvasElement) {
    const c = cv.getContext('2d')!, S = cv.width, k = S / (WORLD * 2); c.drawImage(this.mapBase, 0, 0, S, S);
    c.font = 'bold 13px system-ui'; c.textAlign = 'center';
    for (const d of DISTRICTS) { c.fillStyle = '#2a1840'; c.fillText(d.name, (d.x + WORLD) * k, (WORLD - d.z) * k); }
    for (const m of this.bigMarks) { c.fillStyle = m.col; c.strokeStyle = '#1a1030'; c.lineWidth = 2; c.beginPath(); c.arc((m.x + WORLD) * k, (WORLD - m.z) * k, m.big ? 7 : 4, 0, Math.PI * 2); c.fill(); c.stroke(); }
    c.save(); c.translate((this.me.x + WORLD) * k, (WORLD - this.me.z) * k); c.rotate(this.me.yaw); c.fillStyle = '#ff3d8b'; c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -11); c.lineTo(7, 7); c.lineTo(0, 3); c.lineTo(-7, 7); c.closePath(); c.fill(); c.stroke(); c.restore();
  }

  // ---------------- Sprechblasen ----------------
  private bub: { e: HTMLElement; until: number; get: () => [number, number, number] }[] = [];
  bubble(text: string, get: () => [number, number, number]) {
    const e = this.bubbles.appendChild(el('div', 'bub', esc(text))); this.bub.push({ e, until: performance.now() + 3500, get });
    if (this.bub.length > 4) { this.bub[0].e.remove(); this.bub.shift(); }
  }
  updateBubbles(project: (p: [number, number, number]) => { x: number; y: number; vis: boolean }) {
    const now = performance.now();
    this.bub = this.bub.filter(b => { if (now > b.until) { b.e.remove(); return false; } const p = project(b.get()); b.e.style.display = p.vis ? '' : 'none'; b.e.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`; return true; });
  }
}
export { questById };
