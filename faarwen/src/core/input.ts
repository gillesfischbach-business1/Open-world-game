/**
 * Eingabe: Tastatur + Maus am PC, virtueller Joystick + Wischen am Handy, Fernsteuerung im Cloud-Betrieb.
 * Aktionen (Interagieren, Farbpuls …) laufen über `on(action)`, damit Knöpfe, Tasten und Server gleich wirken.
 */
export type Action = 'interact' | 'pulse' | 'jump' | 'car' | 'menu' | 'map' | 'quests' | 'next' | 'prev' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'photo';
const KEYMAP: Record<string, Action> = {
  KeyE: 'interact', KeyQ: 'pulse', Space: 'jump', KeyF: 'car', Tab: 'menu', KeyI: 'menu', KeyM: 'map', KeyJ: 'quests',
  Digit1: 'c1', Digit2: 'c2', Digit3: 'c3', Digit4: 'c4', Digit5: 'c5', Digit6: 'c6', KeyR: 'next', KeyP: 'photo',
};

export class Input {
  keys = new Set<string>(); look = { x: 0, y: 0 }; joy = { x: 0, y: 0 }; private remoteJoy = { x: 0, y: 0 };
  touch: boolean; private handlers: ((a: Action) => void)[] = []; jumpHeld = false; blocked = false;
  constructor(private canvas: HTMLCanvasElement) {
    this.touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    addEventListener('keydown', e => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!e.repeat) { const a = KEYMAP[e.code]; if (a) { this.emit(a); if (e.code === 'Tab' || e.code === 'Space') e.preventDefault(); } }
      this.keys.add(e.code); if (e.code === 'Space') this.jumpHeld = true;
    });
    addEventListener('keyup', e => { this.keys.delete(e.code); if (e.code === 'Space') this.jumpHeld = false; });
    addEventListener('blur', () => { this.keys.clear(); this.jumpHeld = false; });
    // Maus: ziehen zum Umsehen (kein Zeiger-Fang nötig, funktioniert auch im Stream)
    let drag = false, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; drag = true; lx = e.clientX; ly = e.clientY; });
    addEventListener('pointerup', e => { if (e.pointerType !== 'touch') drag = false; });
    addEventListener('pointermove', e => { if (!drag || e.pointerType === 'touch') return; this.look.x += (e.clientX - lx) * 0.005; this.look.y += (e.clientY - ly) * 0.004; lx = e.clientX; ly = e.clientY; });
    canvas.addEventListener('wheel', e => { this.zoom += Math.sign(e.deltaY); }, { passive: true });
    if (this.touch) this.setupTouch();
  }
  zoom = 0;
  /** Empfindlichkeit beim Wischen (Optionen) */
  sens = +(localStorage.getItem('faarwen-sens') ?? 1) || 1; invertY = localStorage.getItem('faarwen-inv') === '1';
  on(f: (a: Action) => void) { this.handlers.push(f); }
  emit(a: Action) { if (this.blocked && a !== 'menu' && a !== 'interact' && a !== 'map' && a !== 'quests' && a !== 'jump') return; for (const h of this.handlers) h(a); }
  setRemoteJoy(x: number, y: number) { this.remoteJoy.x = x; this.remoteJoy.y = y; }

  /** Bewegungsrichtung: x = rechts, y = vorwärts (−1…1) */
  move(): { x: number; y: number; sprint: boolean } {
    if (this.blocked) return { x: 0, y: 0, sprint: false };
    let x = 0, y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    x += this.joy.x + this.remoteJoy.x; y -= this.joy.y + this.remoteJoy.y;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Math.hypot(this.joy.x, this.joy.y) > 0.92 || Math.hypot(this.remoteJoy.x, this.remoteJoy.y) > 0.92;
    return { x, y, sprint };
  }

  private setupTouch() {
    const zone = document.createElement('div'); zone.className = 'joyzone'; document.body.appendChild(zone);
    const knob = document.createElement('div'); knob.className = 'joyknob'; zone.appendChild(knob);
    const ring = document.createElement('div'); ring.className = 'joyring'; zone.appendChild(ring);
    let jid = -1, ox = 0, oy = 0; const R = 56;
    zone.addEventListener('touchstart', e => { const t = e.changedTouches[0]; jid = t.identifier; ox = t.clientX; oy = t.clientY; ring.style.cssText = knob.style.cssText = `display:block;left:${ox}px;top:${oy}px`; e.preventDefault(); }, { passive: false });
    zone.addEventListener('touchmove', e => {
      for (const t of Array.from(e.changedTouches)) if (t.identifier === jid) {
        let dx = t.clientX - ox, dy = t.clientY - oy; const L = Math.hypot(dx, dy); if (L > R) { dx *= R / L; dy *= R / L; }
        knob.style.left = ox + dx + 'px'; knob.style.top = oy + dy + 'px'; this.joy.x = dx / R; this.joy.y = dy / R;
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) if (t.identifier === jid) { jid = -1; this.joy.x = this.joy.y = 0; knob.style.display = ring.style.display = 'none'; } };
    zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
    // rechte Bildschirmhälfte: wischen = umsehen
    let lid = -1, lx = 0, ly = 0;
    this.canvas.addEventListener('touchstart', e => { for (const t of Array.from(e.changedTouches)) if (lid < 0) { lid = t.identifier; lx = t.clientX; ly = t.clientY; } }, { passive: true });
    this.canvas.addEventListener('touchmove', e => { for (const t of Array.from(e.changedTouches)) if (t.identifier === lid) { this.look.x += (t.clientX - lx) * 0.008 * this.sens; this.look.y += (t.clientY - ly) * 0.006 * this.sens * (this.invertY ? -1 : 1); lx = t.clientX; ly = t.clientY; } e.preventDefault(); }, { passive: false });
    const lend = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) if (t.identifier === lid) lid = -1; };
    this.canvas.addEventListener('touchend', lend); this.canvas.addEventListener('touchcancel', lend);
  }
}
