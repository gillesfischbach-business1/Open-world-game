import type { Network, Path, JNode } from '../world/network';

/** Kante im Straßengraphen: Weg p in Richtung dir von Knoten zu Knoten `to` */
export interface Edge { p: Path; dir: 1 | -1; to: JNode; cost: number; /** gegen die Einbahn (nur Polizei) */ wrong: boolean; }
/** Startpunkt einer Suche: Knoten, bisherige Kosten, Kennung (z. B. gewählte Weiterfahrt) */
export interface Start { node: JNode; g: number; tag: number; }
export interface RouteOpts { nd?: boolean; garage?: boolean; wrong?: boolean; maxExp?: number; /** keine Sackgassen (Busse wenden dort nicht) */ noDead?: boolean; }
export interface Near { p: Path; s: number; d: number; dx: number; dz: number; }

/**
 * Straßengraph für Routensuche (Polizei, Busse, Parken): Knoten = Kreuzungen (JNode), Kanten = Fahrwege.
 * Kosten ≈ Fahrzeit in Metern bei 50 km/h (schnelle Straßen billiger, Zufahrten/Parkhäuser teurer).
 * Dazu: Zusammenhangs-Komponenten (isolierte Wegstücke erkennen) und ein Raster für schnelle Nächster-Punkt-Suche.
 * Alles einmal beim Start berechnet; eine Suche (A*) kostet auf dem Belval-Netz Bruchteile einer Millisekunde.
 */
export class RoadNav {
  private out: Edge[][] = [];
  /** Komponente je Knoten-ID und Knotenzahl je Komponente */ private comp: Int32Array; private compN: number[] = [];
  private grid = new Map<number, number[]>(); private static C = 24;
  constructor(private net: Network) {
    const N = net.nodes.length; for (let i = 0; i < N; i++) this.out.push([]);
    for (const p of net.paths) {
      if (!p.drive || p.foot) continue; const a = p.node[0], b = p.node[1]; if (!a || !b) continue;
      const k = 50 / Math.max(20, Math.min(70, p.vmax || 50)), base = p.len * k * (p.nd ? 2.5 : 1) * (p.garage ? 3 : 1);
      this.out[a.id].push({ p, dir: 1, to: b, cost: base, wrong: false });
      this.out[b.id].push({ p, dir: -1, to: a, cost: p.oneway ? base * 3 : base, wrong: p.oneway });
    }
    // Komponenten (ungerichtet)
    this.comp = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      if (this.comp[i] >= 0) continue; const id = this.compN.length; let n = 0; const st = [i]; this.comp[i] = id;
      while (st.length) { const j = st.pop()!; n++; for (const e of this.out[j]) if (this.comp[e.to.id] < 0) { this.comp[e.to.id] = id; st.push(e.to.id); } }
      this.compN.push(n);
    }
    // Raster der Fahrweg-Abschnitte
    const C = RoadNav.C;
    for (const p of net.paths) {
      if (!p.drive || p.foot) continue;
      for (let i = 0; i + 1 < p.x.length; i++) {
        const x0 = Math.floor(Math.min(p.x[i], p.x[i + 1]) / C), x1 = Math.floor(Math.max(p.x[i], p.x[i + 1]) / C), z0 = Math.floor(Math.min(p.z[i], p.z[i + 1]) / C), z1 = Math.floor(Math.max(p.z[i], p.z[i + 1]) / C);
        for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) { const k = this.key(gx, gz); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(p.id, i); }
      }
    }
  }
  private key(gx: number, gz: number) { return (gx + 4096) * 8192 + (gz + 4096); }
  /** gehört der Weg zum zusammenhängenden Straßennetz (nicht zu einem abgeschnittenen Stück)? */
  connected(p: Path) { const n = p.node[0]; return !!n && this.compN[this.comp[n.id]] >= 20; }
  /** Komponente (zusammenhängendes Teilnetz) eines Wegs; −1 ohne Knoten. Belval zerfällt in Teilnetze (Tunnel fehlen im Netz). */
  compOf(p: Path) { const n = p.node[0]; return n ? this.comp[n.id] : -1; }
  /** Sackgasse für normale Fahrzeuge: am Knoten geht es (ohne Wenden, Einbahn beachtet, ohne Zufahrten) nicht weiter als zurück über via */
  deadEnd(nd: JNode, via: Path) { for (const e of this.out[nd.id]) if (e.p !== via && !e.wrong && !e.p.nd && !e.p.garage) return false; return true; }
  /** Weiterfahrten ab Knoten nd */
  edges(nd: JNode) { return this.out[nd.id]; }
  /** nächster Punkt auf einem Fahrweg (Raster), y = NaN: Höhe egal, sonst Höhenunterschied zählt doppelt; segOk prüft die Abschnittsrichtung */
  nearest(x: number, y: number, z: number, maxD: number, accept: (p: Path) => boolean, segOk?: (p: Path, dx: number, dz: number) => boolean): Near | null {
    const C = RoadNav.C, net = this.net; let best: Near | null = null; const seen = new Set<number>();
    for (let gx = Math.floor((x - maxD) / C); gx <= Math.floor((x + maxD) / C); gx++) for (let gz = Math.floor((z - maxD) / C); gz <= Math.floor((z + maxD) / C); gz++) {
      const l = this.grid.get(this.key(gx, gz)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        const p = net.paths[l[k]], i = l[k + 1], tag = l[k] * 4096 + i; if (seen.has(tag)) continue; seen.add(tag); if (!accept(p)) continue;
        const ax = p.x[i], az = p.z[i], dx = p.x[i + 1] - ax, dz = p.z[i + 1] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), L = Math.sqrt(L2);
        if (segOk && !segOk(p, dx / L, dz / L)) continue;
        const d = Math.hypot(ax + dx * t - x, az + dz * t - z) + (Number.isNaN(y) ? 0 : Math.abs(p.y[i] + (p.y[i + 1] - p.y[i]) * t - y) * 2);
        if (d < maxD && (!best || d < best.d)) best = { p, s: p.s[i] + t * L, d, dx: dx / L, dz: dz / L };
      }
    }
    return best;
  }
  /**
   * A*-Suche: von mehreren Startknoten (mit Anfangskosten) zu Zielknoten (Restkosten je Zielknoten).
   * Liefert Kantenfolge, Gesamtkosten und Kennung des benutzten Starts – oder null (nicht erreichbar / zu weit).
   */
  route(starts: Start[], goals: Map<JNode, number>, gx: number, gz: number, o: RouteOpts = {}): { edges: Edge[]; cost: number; tag: number } | null {
    if (!starts.length || !goals.size) return null;
    const g = new Map<JNode, number>(), prev = new Map<JNode, Edge | null>(), tagOf = new Map<JNode, number>(), done = new Set<JNode>();
    const H = (n: JNode) => Math.hypot(n.x - gx, n.z - gz) * 0.7; // zulässig: schnellste Straße 70 km/h
    const heap: Array<[number, JNode]> = [];
    const push = (f: number, n: JNode) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
    const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
    for (const s of starts) if (s.g < (g.get(s.node) ?? 1e18)) { g.set(s.node, s.g); prev.set(s.node, null); tagOf.set(s.node, s.tag); push(s.g + H(s.node), s.node); }
    let best: JNode | null = null, bestC = 1e18, exp = 0; const maxExp = o.maxExp ?? 5000;
    while (heap.length) {
      const [f, n] = pop(); if (done.has(n)) continue; if (f >= bestC) break; done.add(n);
      const gn = g.get(n)!, rest = goals.get(n); if (rest !== undefined && gn + rest < bestC) { bestC = gn + rest; best = n; }
      if (++exp > maxExp) break;
      for (const e of this.out[n.id]) {
        if ((e.wrong && !o.wrong) || (e.p.nd && !o.nd) || (e.p.garage && !o.garage) || (o.noDead && !goals.has(e.to) && this.deadEnd(e.to, e.p))) continue;
        const ng = gn + e.cost; if (ng < (g.get(e.to) ?? 1e18)) { g.set(e.to, ng); prev.set(e.to, e); tagOf.set(e.to, tagOf.get(n)!); push(ng + H(e.to), e.to); }
      }
    }
    if (!best) return null;
    const edges: Edge[] = []; let n: JNode = best;
    for (let k = 0; k < 10000; k++) { const e = prev.get(n); if (!e) break; edges.push(e); n = e.dir === 1 ? e.p.node[0]! : e.p.node[1]!; }
    edges.reverse(); return { edges, cost: bestC, tag: tagOf.get(best)! };
  }
}
