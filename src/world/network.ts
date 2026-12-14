import type { WorldData } from './data';

type H = (x: number, z: number) => number;

/** Ein befahrbarer/begehbarer Weg (eine OSM-Straße) mit Punkten inkl. Höhe und Längen. */
export interface Path {
  id: number; x: Float32Array; y: Float32Array; z: Float32Array; s: Float32Array; len: number;
  hw: number; oneway: boolean; walk: boolean; drive: boolean; foot: boolean; vmax: number;
  /** angrenzende Wege an Anfang (0) und Ende (1): [Weg, beginnt dort?] */
  link: [Array<[number, boolean]>, Array<[number, boolean]>];
  /** Straßenart: n Haupt-, v Orts-, ra Kreisverkehr, r Auffahrt, s Zufahrt, pk Parkhaus, f Fußweg */ t: string;
  /** Fahrspuren je Richtung [mit dem Weg, gegen den Weg] (Einbahn: [n, 0]) */ lanes: [number, number];
  /** nur Zufahrt (Parkplatz-Gasse, Einfahrt) – Durchgangsverkehr meidet sie */ nd: boolean;
  /** Kreuzungsknoten an Anfang (0) und Ende (1) – nur für Fahrwege */ node: [JNode | null, JNode | null];
  /** Halte-Punkte auf der Strecke (Ampel ohne Kreuzung, Zebrastreifen) */ marks: Mark[];
  /** Parkhaus-Name (nur Parkhaus-Wege) */ garage?: string;
}
export interface Sample { x: number; y: number; z: number; dx: number; dz: number; }
/** Ende eines Wegs an einem Knoten */
export interface NodeEnd { p: Path; e: 0 | 1; /** Fahrtrichtung in den Knoten hinein (Gierwinkel) */ hIn: number; /** Vorfahrt-Rang */ rank: number; /** Ampelgruppe (0/1) oder −1 */ group: number; }
/** Kreuzung / Einmündung / Wegteilung */
export interface JNode {
  id: number; x: number; y: number; z: number; ends: NodeEnd[];
  /** Ampel geregelt */ signal: boolean; /** Teil eines Kreisverkehrs */ ra: boolean;
  /** Abstand der Haltelinie / des Bogenanfangs vom Knotenmittelpunkt */ cut: number;
  /** freigegebenes Fahrzeug (Auflösung gegenseitigen Wartens) */ grant: unknown; grantT: number;
}
export interface Mark { s: number; kind: 'signal' | 'crossing'; x: number; z: number; }
/** Ampel-Standort: Mittelpunkt und Richtung der Gruppe 0 */
export interface SignalSite { x: number; z: number; ax: number; az: number; }

const RANK: Record<string, number> = { ra: 4, n: 3, v: 2, r: 1.5, s: 1, pk: 0.5 };
export const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/**
 * Straßennetz aus den Kartendaten: Autos fahren rechts (Rechtsverkehr) auf Spuren, Fußgänger auf dem Gehweg.
 * Wege werden an ihren Endpunkten verknüpft (Abstand < 4 m, gleiche Höhe), Fahrwege zusätzlich zu Knoten
 * (Kreuzungen) zusammengefasst – mit Vorfahrt-Rang je Zufahrt, Ampelgruppen und Haltelinien.
 */
export class Network {
  paths: Path[] = []; nodes: JNode[] = [];
  constructor(w: WorldData, height: H, extra: Path[] = []) {
    for (const r of w.roads) {
      if (r.tu) continue;
      const n = Math.floor(r.p.length / 3); if (n < 2) continue;
      const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), s = new Float32Array(n);
      for (let i = 0; i < n; i++) { x[i] = r.p[i * 3]; z[i] = r.p[i * 3 + 1]; y[i] = height(x[i], z[i]) + (r.p[i * 3 + 2] || 0) + 0.06; if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]); }
      if (s[n - 1] < 8) continue;
      const ln = Array.isArray(r.ln) ? Math.max(1, r.ln[0] + (r.ln[1] || 0)) : Math.max(1, r.ln || 1), ow = !!r.ow;
      const lanes: [number, number] = ow ? [ln, 0] : [Math.max(1, Math.ceil(ln / 2)), Math.max(1, Math.floor(ln / 2))];
      this.paths.push({ id: this.paths.length, x, y, z, s, len: s[n - 1], hw: Math.max(2.2, r.hw), oneway: ow, walk: r.sw !== 0 || (r.t !== 'n' && r.t !== 'ra'), drive: true /* auch Parkplatz-Gassen (nd): KI-Autos parken dort; Durchgangsverkehr meidet nd */, foot: false, vmax: Math.min(r.vmax || 50, 70), link: [[], []],
        t: r.t, lanes, nd: !!r.nd, node: [null, null], marks: [] });
    }
    // Fußwege (nur für Fußgänger, mittig begehbar); lange Abschnitte in 3-m-Schritte teilen
    for (const [, f] of w.PA) {
      const raw: number[][] = [];
      for (let i = 0; i + 1 < f.length; i += 2) {
        if (raw.length) { const [px, pz] = raw[raw.length - 1], L = Math.hypot(f[i] - px, f[i + 1] - pz), k = Math.floor(L / 3); for (let j = 1; j < k; j++) raw.push([px + (f[i] - px) * j / k, pz + (f[i + 1] - pz) * j / k]); }
        raw.push([f[i], f[i + 1]]);
      }
      const n = raw.length; if (n < 2) continue;
      const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), s = new Float32Array(n);
      for (let i = 0; i < n; i++) { x[i] = raw[i][0]; z[i] = raw[i][1]; y[i] = height(x[i], z[i]) + 0.05; if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]); }
      if (s[n - 1] < 6) continue;
      this.paths.push({ id: this.paths.length, x, y, z, s, len: s[n - 1], hw: 0, oneway: false, walk: true, drive: false, foot: true, vmax: 0, link: [[], []], t: 'f', lanes: [0, 0], nd: false, node: [null, null], marks: [] });
    }
    // zusätzliche Wege (Parkhäuser): Punkte mit eigener Höhe
    for (const p of extra) { p.id = this.paths.length; this.paths.push(p); }
    // Endpunkte verknüpfen (einfaches Raster für schnelle Suche); Höhe muss passen (Parkhaus-Ebenen, Brücken)
    const ends: Array<{ p: number; e: 0 | 1; x: number; y: number; z: number }> = [];
    for (const p of this.paths) { const n = p.x.length - 1; ends.push({ p: p.id, e: 0, x: p.x[0], y: p.y[0], z: p.z[0] }, { p: p.id, e: 1, x: p.x[n], y: p.y[n], z: p.z[n] }); }
    const grid = new Map<string, typeof ends>(), key = (x: number, z: number) => Math.floor(x / 8) + ',' + Math.floor(z / 8);
    for (const e of ends) { const k = key(e.x, e.z); (grid.get(k) ?? grid.set(k, []).get(k)!).push(e); }
    const parent = ends.map((_, i) => i), find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
    const idx = new Map(ends.map((e, i) => [e, i]));
    for (const a of ends) {
      const gx = Math.floor(a.x / 8), gz = Math.floor(a.z / 8);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of grid.get(gx + i + ',' + (gz + j)) ?? []) {
        if (b.p === a.p || Math.hypot(a.x - b.x, a.z - b.z) > 4 || Math.abs(a.y - b.y) > 1.6) continue;
        this.paths[a.p].link[a.e].push([b.p, b.e === 0]);
        const pa = this.paths[a.p], pb = this.paths[b.p];
        if (pa.drive && pb.drive && !pa.foot && !pb.foot) parent[find(idx.get(a)!)] = find(idx.get(b)!);
      }
    }
    // Knoten der Fahrwege
    const byRoot = new Map<number, number[]>();
    ends.forEach((e, i) => { const p = this.paths[e.p]; if (!p.drive || p.foot) return; const r = find(i); (byRoot.get(r) ?? byRoot.set(r, []).get(r)!).push(i); });
    for (const list of byRoot.values()) {
      const nd: JNode = { id: this.nodes.length, x: 0, y: 0, z: 0, ends: [], signal: false, ra: false, cut: 0, grant: null, grantT: 0 };
      for (const i of list) {
        const e = ends[i], p = this.paths[e.p]; nd.x += e.x / list.length; nd.y += e.y / list.length; nd.z += e.z / list.length;
        const h = this.endHeading(p, e.e);
        nd.ends.push({ p, e: e.e, hIn: h, rank: RANK[p.t] ?? 1, group: -1 }); p.node[e.e] = nd; if (p.t === 'ra') nd.ra = true;
      }
      // Bogen-/Haltelinien-Abstand: breiteste querende Straße + Rand
      let hwMax = 0; for (const x of nd.ends) hwMax = Math.max(hwMax, x.p.hw);
      nd.cut = nd.ends.length <= 2 ? 2.5 : Math.min(12, Math.max(4, hwMax + 1.5));
      this.nodes.push(nd);
    }
  }
  /** Fahrtrichtung (Gierwinkel), mit der man am Ende e in den Knoten hineinfährt */
  private endHeading(p: Path, e: 0 | 1) {
    const n = p.x.length - 1, k = Math.min(n, 3);
    // Richtung über einige Meter (glatter als das letzte Teilstück)
    if (e === 1) { let i = n - 1; while (i > 0 && p.s[n] - p.s[i] < 5) i--; return Math.atan2(p.x[n] - p.x[i], p.z[n] - p.z[i]); }
    let i = 1; while (i < n && p.s[i] < 5) i++; void k; return Math.atan2(p.x[0] - p.x[i], p.z[0] - p.z[i]);
  }
  /** Rang einer Zufahrt herabsetzen (Vorfahrt-achten-/Stopp-Schild aus OSM in der Nähe) */
  applyGiveWay(pts: number[][]) {
    for (const [x, z] of pts) {
      let best: NodeEnd | null = null, bd = 22;
      for (const nd of this.nodes) { if (nd.ends.length < 3 || Math.abs(nd.x - x) > 30 || Math.abs(nd.z - z) > 30) continue;
        for (const e of nd.ends) { const n = e.p.x.length - 1, i = e.e ? n : 0, d = Math.hypot(e.p.x[i] - x, e.p.z[i] - z); if (d < bd && this.distToPath(e.p, x, z) < e.p.hw + 6) { bd = d; best = e; } } }
      if (best) best.rank = 0;
    }
  }
  /** Ampeln den Knoten zuordnen (Gruppe je Zufahrt nach Richtung); Ampeln ohne Knoten → Haltepunkt auf der Strecke */
  applySignals(sites: SignalSite[]) {
    for (const st of sites) {
      let any = false;
      for (const nd of this.nodes) {
        if (nd.ends.length < 3 || Math.hypot(nd.x - st.x, nd.z - st.z) > 28) continue;
        nd.signal = true; any = true;
        for (const e of nd.ends) { const dx = Math.sin(e.hIn), dz = Math.cos(e.hIn); e.group = Math.abs(dx * st.ax + dz * st.az) > 0.6 ? 0 : 1; }
      }
      if (!any) this.addMark(st.x, st.z, 'signal');
    }
    // innere Zufahrten großer Kreuzungen (kurzer Weg zwischen zwei Ampelknoten): dort nicht noch einmal halten
    for (const nd of this.nodes) if (nd.signal) for (const e of nd.ends) { const o = e.p.node[1 - e.e as 0 | 1]; if (o && o !== nd && o.signal && e.p.len < 30) e.group = -1; }
  }
  /** Zebrastreifen als Haltepunkt auf dem nächsten Fahrweg */
  addMark(x: number, z: number, kind: Mark['kind']) {
    let best: Path | null = null, bs = 0, bd = 1e9;
    for (const p of this.paths) {
      if (!p.drive || p.foot) continue;
      for (let i = 0; i + 1 < p.x.length; i++) {
        const ax = p.x[i], az = p.z[i], bx = p.x[i + 1], bz = p.z[i + 1]; if (Math.min(ax, bx) > x + 12 || Math.max(ax, bx) < x - 12 || Math.min(az, bz) > z + 12 || Math.max(az, bz) < z - 12) continue;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (d < bd) { bd = d; best = p; bs = p.s[i] + t * Math.sqrt(L2); }
      }
    }
    if (!best || bd > best.hw + 3) return;
    // nicht direkt im Knoten (dort regelt die Kreuzung)
    if ((best.node[0] && best.node[0].ends.length > 2 && bs < best.node[0].cut) || (best.node[1] && best.node[1].ends.length > 2 && best.len - bs < best.node[1].cut)) return;
    best.marks.push({ s: bs, kind, x, z }); best.marks.sort((a, b) => a.s - b.s);
  }
  private distToPath(p: Path, x: number, z: number) {
    let bd = 1e9; for (let i = 0; i + 1 < p.x.length; i++) { const ax = p.x[i], az = p.z[i], dx = p.x[i + 1] - ax, dz = p.z[i + 1] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); bd = Math.min(bd, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return bd;
  }
  /** Anzahl Fahrspuren in Fahrtrichtung dir */
  laneCount(p: Path, dir: 1 | -1) { return Math.max(1, dir === 1 ? p.lanes[0] : (p.oneway ? 1 : p.lanes[1])); }
  /** seitlicher Versatz der Spur r (0 = ganz rechts) in Fahrtrichtung dir – Rechtsverkehr */
  laneOffset(p: Path, dir: 1 | -1, r: number) {
    const n = this.laneCount(p, dir); r = Math.max(0, Math.min(n - 1, r));
    if (p.oneway) { const w = 2 * p.hw / n; return p.hw - (r + 0.5) * w; }
    const w = p.hw / n; return p.hw - (r + 0.5) * w;
  }
  /** Position auf Weg p bei Strecke s, seitlich versetzt (positiv = rechts in Fahrtrichtung dir). */
  sample(p: Path, s: number, dir: 1 | -1, side: number, out: Sample): Sample {
    s = Math.max(0, Math.min(p.len, s));
    let lo = 0, hi = p.s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.s[m] <= s) lo = m; else hi = m; }
    const seg = p.s[hi] - p.s[lo] || 1, f = (s - p.s[lo]) / seg;
    let dx = p.x[hi] - p.x[lo], dz = p.z[hi] - p.z[lo]; const L = Math.hypot(dx, dz) || 1; dx = dx / L * dir; dz = dz / L * dir;
    out.x = p.x[lo] + (p.x[hi] - p.x[lo]) * f - dz * side; out.z = p.z[lo] + (p.z[hi] - p.z[lo]) * f + dx * side;
    out.y = p.y[lo] + (p.y[hi] - p.y[lo]) * f; out.dx = dx; out.dz = dz;
    return out;
  }
  /** Steigung (dy/ds) auf Weg p bei s in Fahrtrichtung dir */
  slope(p: Path, s: number, dir: 1 | -1) {
    s = Math.max(0, Math.min(p.len, s));
    let lo = 0, hi = p.s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.s[m] <= s) lo = m; else hi = m; }
    return (p.y[hi] - p.y[lo]) / (p.s[hi] - p.s[lo] || 1) * dir;
  }
  /** mögliche Weiterfahrten am Ende (für Autos: Einbahn beachten) */
  options(p: Path, dir: 1 | -1, filter: (q: Path) => boolean, car: boolean): Array<[Path, 1 | -1]> {
    return p.link[dir === 1 ? 1 : 0].map(([q, atStart]) => [this.paths[q], atStart ? 1 : -1] as [Path, 1 | -1])
      .filter(([q, d]) => filter(q) && (!car || d === 1 || !q.oneway));
  }
  /** nächster Weg am Ende: liefert [Weg, Richtung, Start-s] */
  next(p: Path, dir: 1 | -1, rnd: number, filter: (q: Path) => boolean, car: boolean): [Path, 1 | -1, number] {
    const opts = p.link[dir === 1 ? 1 : 0].map(([q, atStart]) => [this.paths[q], atStart] as const)
      .filter(([q, atStart]) => filter(q) && (!car || atStart || !q.oneway));
    if (opts.length) { const [q, atStart] = opts[Math.floor(rnd * opts.length) % opts.length]; return atStart ? [q, 1, 0] : [q, -1, q.len]; }
    if (!car || !p.oneway) return [p, (dir === 1 ? -1 : 1), dir === 1 ? p.len : 0]; // umdrehen
    return [p, 1, 0];
  }
  /** zufälliger Punkt auf einem Weg im Abstand [r0, r1] um (x, z) */
  pick(x: number, z: number, r0: number, r1: number, rnd: () => number, filter: (q: Path) => boolean): [Path, number] | null {
    // alle Wegpunkte im Ring sammeln, dann zufällig wählen (nach Weglänge gewichtet durch Punktdichte)
    const cand: Array<[Path, number]> = [];
    for (const p of this.paths) {
      if (!filter(p)) continue;
      for (let i = 0; i < p.x.length; i++) { const d = Math.hypot(p.x[i] - x, p.z[i] - z); if (d >= r0 && d <= r1) cand.push([p, p.s[i]]); }
    }
    return cand.length ? cand[Math.floor(rnd() * cand.length)] : null;
  }
  /** nächster Punkt auf einem Fahrweg (Weg, s, Abstand) – z. B. um ein Auto nach einem Unfall wieder einzufädeln */
  nearestDrive(x: number, y: number, z: number, maxD: number): { p: Path; s: number; d: number; dx: number; dz: number } | null {
    let best: { p: Path; s: number; d: number; dx: number; dz: number } | null = null;
    for (const p of this.paths) {
      if (!p.drive || p.foot) continue;
      for (let i = 0; i + 1 < p.x.length; i++) {
        const ax = p.x[i], az = p.z[i], bx = p.x[i + 1], bz = p.z[i + 1]; if (Math.min(ax, bx) > x + maxD || Math.max(ax, bx) < x - maxD || Math.min(az, bz) > z + maxD || Math.max(az, bz) < z - maxD) continue;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(ax + dx * t - x, az + dz * t - z) + (Number.isNaN(y) ? 0 : Math.abs(p.y[i] - y) * 2); /* y = NaN: Höhe egal */ const L = Math.sqrt(L2);
        if (d < maxD && (!best || d < best.d)) best = { p, s: p.s[i] + t * L, d, dx: dx / L, dz: dz / L };
      }
    }
    return best;
  }
}
