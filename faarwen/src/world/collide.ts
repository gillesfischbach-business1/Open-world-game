/**
 * Einfache, schnelle Kollision ohne Physik-Engine (spart Download und Rechenzeit auf Handys):
 * Gebäude als gedrehte Rechtecke, Bäume/Säulen als Kreise, in einem Raster von 16 m.
 */
interface Box { x: number; z: number; hx: number; hz: number; c: number; s: number; top: number; bot: number }
interface Circ { x: number; z: number; r: number }
const CELL = 16;
const grid = new Map<number, { b: Box[]; c: Circ[] }>();
const key = (i: number, j: number) => (i + 1000) * 4000 + (j + 1000);
function cellsFor(x: number, z: number, r: number, f: (k: number) => void) {
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) f(key(i, j));
}
const slot = (k: number) => { let s = grid.get(k); if (!s) grid.set(k, s = { b: [], c: [] }); return s; };

export function addBox(x: number, z: number, sx: number, sz: number, rot: number, top = 99, bot = -99) {
  const b: Box = { x, z, hx: sx / 2, hz: sz / 2, c: Math.cos(rot), s: Math.sin(rot), top, bot };
  cellsFor(x, z, Math.hypot(sx, sz) / 2, k => slot(k).b.push(b));
}
export function addCircle(x: number, z: number, r: number) { const c = { x, z, r }; cellsFor(x, z, r, k => slot(k).c.push(c)); }

const reserved: Circ[] = [];
/** Platz freihalten (nur für die Bebauung, kein Hindernis) */
export function reserve(x: number, z: number, r: number) { reserved.push({ x, z, r }); }
/** Ist hier schon etwas? (für die Platzierung von Gebäuden) */
export function occupied(x: number, z: number, r: number): boolean {
  for (const c of reserved) if (Math.hypot(x - c.x, z - c.z) < r + c.r) return true;
  let hit = false;
  cellsFor(x, z, r, k => {
    const s = grid.get(k); if (!s || hit) return;
    for (const b of s.b) { if (Math.hypot(x - b.x, z - b.z) < r + Math.hypot(b.hx, b.hz)) { hit = true; return; } }
    for (const c of s.c) if (Math.hypot(x - c.x, z - c.z) < r + c.r) { hit = true; return; }
  });
  return hit;
}

/** Schiebt einen Kreis (Figur/Auto) aus Hindernissen heraus. Gibt zurück, ob etwas getroffen wurde. */
export function pushOut(p: { x: number; z: number }, r: number, y = 0): boolean {
  let hit = false;
  cellsFor(p.x, p.z, r, k => {
    const s = grid.get(k); if (!s) return;
    for (const b of s.b) {
      if (y > b.top || y + 1.8 < b.bot) continue;
      // in lokale Koordinaten des Rechtecks
      const dx = p.x - b.x, dz = p.z - b.z;
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      const cx = Math.max(-b.hx, Math.min(b.hx, lx)), cz = Math.max(-b.hz, Math.min(b.hz, lz));
      let ex = lx - cx, ez = lz - cz, d = Math.hypot(ex, ez);
      if (d >= r) continue;
      hit = true;
      if (d < 1e-4) { // Mittelpunkt im Rechteck: zur nächsten Kante
        const px = b.hx - Math.abs(lx), pz = b.hz - Math.abs(lz);
        if (px < pz) { ex = Math.sign(lx) || 1; ez = 0; d = 0; const nl = (b.hx + r) * ex; const wx = nl * b.c + lz * b.s, wz = -nl * b.s + lz * b.c; p.x = b.x + wx; p.z = b.z + wz; }
        else { ez = Math.sign(lz) || 1; ex = 0; const nl = (b.hz + r) * ez; const wx = lx * b.c + nl * b.s, wz = -lx * b.s + nl * b.c; p.x = b.x + wx; p.z = b.z + wz; }
        continue;
      }
      const push = (r - d) / d; const qx = lx + ex * push, qz = lz + ez * push;
      p.x = b.x + qx * b.c + qz * b.s; p.z = b.z - qx * b.s + qz * b.c;
    }
    for (const c of s.c) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = r + c.r;
      if (d < m && d > 1e-4) { hit = true; p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; }
    }
  });
  return hit;
}

/** Liegt ein Punkt in einem Gebäude? (für die Kamera) */
export function solidAt(x: number, y: number, z: number): boolean {
  const s = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!s) return false;
  for (const b of s.b) {
    if (y > b.top || y < b.bot) continue;
    const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
    if (Math.abs(lx) < b.hx + 0.3 && Math.abs(lz) < b.hz + 0.3) return true;
  }
  return false;
}
