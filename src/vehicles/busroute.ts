import type { Path, JNode } from '../world/network';
import type { RoadNav, Start } from './roadnav';

/** Linienverlauf (Ausschnitt von BusLine in traffic.ts) */
export interface LineGeo { pts: number[]; cum: number[]; len: number; }
/** Punkt der Linie, der sicher auf einer befahrbaren Straße liegt (Weg, Strecke, Fahrtrichtung) */
export interface Anchor { u: number; p: Path; s: number; dir: 1 | -1; x: number; z: number; }

const cache = new WeakMap<LineGeo, Anchor[]>();
/** Richtung der Linie bei Strecke u */
export function lineTangent(l: LineGeo, u: number): [number, number] {
  let i = 0; while (i + 2 < l.cum.length && l.cum[i + 1] < u) i++;
  const dx = l.pts[2 * i + 2] - l.pts[2 * i], dz = l.pts[2 * i + 3] - l.pts[2 * i + 1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L];
}
/** Punkt der Linie bei Strecke u */
export function linePoint(l: LineGeo, u: number): [number, number] {
  let i = 0; while (i + 2 < l.cum.length && l.cum[i + 1] < u) i++;
  const seg = l.cum[i + 1] - l.cum[i] || 1, f = Math.max(0, Math.min(1, (u - l.cum[i]) / seg));
  return [l.pts[2 * i] + (l.pts[2 * i + 2] - l.pts[2 * i]) * f, l.pts[2 * i + 1] + (l.pts[2 * i + 3] - l.pts[2 * i + 1]) * f];
}
/**
 * Anker der Linie (alle 12 m): nur wo die OSM-Linie auf einer befahrbaren, zusammenhängenden Straße in passender Richtung
 * liegt. Abschnitte durch Busbahnhöfe ohne Fahrweg (z. B. „Gare routière“) haben keine Anker – der Bus nimmt dort
 * die Straße zum nächsten Anker statt im Kreis zu fahren. Einmal je Linie berechnet.
 */
export function lineAnchors(l: LineGeo, nav: RoadNav): Anchor[] {
  let a = cache.get(l); if (a) return a; a = [];
  for (let u = 6; u < l.len - 2; u += 12) {
    const [x, z] = linePoint(l, u), [tx, tz] = lineTangent(l, u);
    const q = nav.nearest(x, NaN, z, 8, p => p.drive && !p.foot && !p.nd && !p.garage && nav.connected(p), (p, dx, dz) => { const dot = dx * tx + dz * tz; return Math.abs(dot) > 0.75 && !(p.oneway && dot < 0); });
    if (!q) continue;
    const dir: 1 | -1 = q.dx * tx + q.dz * tz >= 0 ? 1 : -1, far = q.p.node[dir === 1 ? 1 : 0];
    if (!far || nav.deadEnd(far, q.p)) continue; // Weg endet im Netz als Sackgasse (Verbindung fehlt): dort nicht hinfahren
    a.push({ u, p: q.p, s: q.s, dir, x, z });
  }
  cache.set(l, a); return a;
}
/** erster Anker ab Strecke u (oder null am Linienende) */
export function anchorAfter(a: Anchor[], u: number): Anchor | null { for (const x of a) if (x.u >= u) return x; return null; }

/**
 * Weiterfahrt an einem Knoten wählen, die am schnellsten zum Anker führt (A* über das Straßennetz).
 * opts: mögliche Weiterfahrten (Weg, Richtung). Liefert den Index oder −1 (Anker nicht erreichbar).
 */
export function chooseToward(nav: RoadNav, opts: Array<{ p: Path; dir: 1 | -1 }>, t: Anchor, from: { x: number; z: number }, slack = 1): number {
  let best = -1, bc = 1e18; const starts: Start[] = [];
  opts.forEach((o, k) => {
    if (o.p === t.p && o.dir === t.dir) { const c = o.dir === 1 ? t.s : o.p.len - t.s; if (c < bc) { bc = c; best = k; } return; }
    const far = o.dir === 1 ? o.p.node[1] : o.p.node[0]; if (far && !nav.deadEnd(far, o.p)) starts.push({ node: far, g: o.p.len, tag: k }); // nicht in Sackgassen
  });
  if (best >= 0) return best;
  const goals = new Map<JNode, number>(), entry = t.dir === 1 ? t.p.node[0] : t.p.node[1];
  if (entry) goals.set(entry, t.dir === 1 ? t.s : t.p.len - t.s);
  const r = nav.route(starts, goals, t.x, t.z, { maxExp: 3000, noDead: true });
  // riesiger Umweg (nur über weit entfernte Schleifen erreichbar): lieber einen späteren Punkt der Linie anfahren
  return r && r.cost < (3 * Math.hypot(t.x - from.x, t.z - from.z) + 400) * slack ? r.tag : -1;
}
/**
 * Weiterfahrt eines Busses: erster Linienpunkt ab u + 40 m, der sinnvoll erreichbar ist; sonst spätere Punkte der Linie
 * (Abschnitte ohne Fahrweg oder nur mit Wenden erreichbar werden übersprungen). Sackgassen werden gemieden.
 * slack > 1: größere Umwege erlaubt (Anfahrt zum Start der nächsten Linie). −1 = keiner (dann Zufall).
 */
export function busChoice(nav: RoadNav, line: LineGeo, u: number, opts: Array<{ p: Path; dir: 1 | -1 }>, from: { x: number; z: number }, slack = 1): number {
  const a = lineAnchors(line, nav); let uu = u + 40;
  for (const step of [60, 90, 120, 160, 220, 300, 400]) {
    const t = anchorAfter(a, uu); if (!t) return -1;
    const k = chooseToward(nav, opts, t, from, slack); if (k >= 0) return k;
    uu = t.u + step;
  }
  return -1;
}
