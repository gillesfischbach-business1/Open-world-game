/**
 * Menschen in Qasrbourg:
 *  - benannte Figuren (Auftraggeber, Händler) stehen an festen Orten und drehen sich zu Noor
 *  - Passanten laufen auf den Gehwegen hin und her und reagieren auf Noors Kleidungsfarbe
 * Was sie sagen, hängt davon ab, ob ihr Viertel noch grau oder wieder bunt ist.
 */
import type { Crowd, Char } from './character';
import { randomLook } from './character';
import { NPCS, type NpcId } from '../game/quests';
import { SHOPS } from '../game/state';
import { P, type PoiId } from '../game/pois';
import { ROADS, groundAt, districtAt, rng } from '../world/layout';
import { pushOut } from '../world/collide';
import type { ColorId } from '../game/colors';

export interface Named { id: string; name: string; role: string; c: Char; shop?: string; homeYaw: number }

// Sätze von Passanten: grau (Sorgen) und bunt (Hoffnung) – je Viertel
const LINES: Record<string, { grau: string[]; bunt: string[] }> = {
  rot: { grau: ['Alles wird teurer. Ich kaufe nur noch das Nötigste.', 'Hier streitet sich jeder mit jedem.', 'Die Mieten, die Preise … wo soll das hinführen?'], bunt: ['Probier mal Samiras Za’atar!', 'Freitags kocht Karim für alle. Komm vorbei!', 'Moien! Salam! Beides gilt hier.'] },
  orange: { grau: ['Ich kenne meine Nachbarn gar nicht mehr.', 'Die Heizkosten fressen mein halbes Gehalt.', 'Abends ist es hier so still.'], bunt: ['Wir grillen heute im Hof, komm doch!', 'Unser Haus hat jetzt Sonnenstrom vom Dach!', 'Bomi Léonie backt wieder für alle.'] },
  gelb: { grau: ['Hast du gelesen? Das Wasser soll vergiftet sein!', 'Ich habe Angst, dass die KI meinen Job übernimmt.', 'Ich scrolle die ganze Nacht und schlafe kaum.'], bunt: ['Bus und Tram sind gratis – ich fahre nur noch so!', 'Wir forschen an Batterien aus Salz. Spannend, oder?', 'Erst prüfen, dann teilen – hab ich gelernt.'] },
  gruen: { grau: ['Schon wieder 38 Grad …', 'Die Bienen sind weg.', 'Warum noch pflanzen, wenn eh alles vertrocknet?'], bunt: ['Riech mal, die Linden blühen!', 'In der Stadt ist es dank der Gärten drei Grad kühler.', 'Wir sammeln jetzt Regenwasser.'] },
  blau: { grau: ['Bei jedem Regen denke ich an 2021.', 'Ich kann nachts nicht schlafen, wenn es stürmt.', 'Der Fluss macht mir Angst.'], bunt: ['Der neue Damm hat gehalten!', 'Siehst du die Forelle da?', 'Am Wasser zu sitzen tut einfach gut.'] },
  lila: { grau: ['Krieg, überall Krieg in den Nachrichten …', 'Die Neuen bleiben unter sich, wir auch.', 'Früher gab es hier Konzerte.'], bunt: ['Elias spielt heute Abend auf dem Platz!', 'Im Atelier lernen Kinder aus zwölf Ländern zusammen malen.', 'Mir wëlle bleiwe wat mir sinn – und offen bleiben.'] },
  weiss: { grau: ['Alles so grau in letzter Zeit.', 'Was soll man da schon machen?'], bunt: ['Was für ein Tag!', 'Die Stadt hat ihre Farbe wieder.'] },
};
const REACT: Record<ColorId | 'weiss', string[]> = {
  rot: ['Wow, auffällig!', 'Rot steht dir – mutig!', 'Uff, Rot … bitte keinen Streit heute.'],
  orange: ['Was für eine warme Farbe!', 'Hey Nachbarin! Magst du einen Tee?', 'Orange macht gute Laune.'],
  gelb: ['Sonnig!', 'Du siehst aus wie ein klarer Gedanke.', 'Gelb – wie unser Campus!'],
  gruen: ['Grün beruhigt die Augen.', 'Bist du aus den Gärten?', 'Frisch wie Frühling.'],
  blau: ['Du wirkst so ruhig.', 'Blau – da vertraut man gleich.', 'Bei dir fühlt man sich sicher.'],
  lila: ['Geheimnisvoll!', 'Eine Künstlerin?', 'Lila, die Farbe der Fantasie.'],
  weiss: ['Moien!', 'Salam!', 'Schönen Tag noch!'],
};

interface Walker { c: Char; road: number; seg: number; t: number; dir: 1 | -1; side: number; speed: number; pause: number; said: number }

export class Npcs {
  named: Named[] = []; walkers: Walker[] = [];
  constructor(private crowd: Crowd, count: number) {
    for (const n of NPCS) { const p = P[n.at]; const c = crowd.add(n.look, p.x, groundAt(p.x, p.z), p.z); c.yaw = Math.atan2(P.hub.x - p.x, P.hub.z - p.z) * 0.3; this.named.push({ id: n.id, name: n.name, role: n.role, c, homeYaw: c.yaw }); }
    const r = rng(5);
    for (const s of SHOPS) { const p = P[s.id as PoiId]; const lk = randomLook(r); lk.top = s.npcLook.top; const c = crowd.add(lk, p.x, groundAt(p.x, p.z), p.z + 0.4); this.named.push({ id: 'laden-' + s.id, name: s.name, role: 'Laden', c, shop: s.id, homeYaw: 0 }); }
    const walkRoads = ROADS.map((rd, i) => ({ rd, i })).filter(x => x.rd.kind !== 'bruecke');
    for (let k = 0; k < count; k++) {
      const { i } = walkRoads[k % walkRoads.length], rd = ROADS[i];
      const w: Walker = { c: crowd.add(randomLook(r)), road: i, seg: 1 + Math.floor(r() * (rd.pts.length - 1)), t: r(), dir: r() < 0.5 ? 1 : -1, side: r() < 0.5 ? -1 : 1, speed: 1.1 + r() * 0.5, pause: 0, said: 0 };
      this.walkers.push(w);
    }
  }
  get(id: NpcId | string) { return this.named.find(n => n.id === id); }

  update(dt: number, px: number, pz: number, outfit: ColorId | 'weiss', bubble: (c: Char, text: string) => void, active: number) {
    for (const n of this.named) {
      const d = Math.hypot(px - n.c.x, pz - n.c.z);
      const want = d < 7 ? Math.atan2(px - n.c.x, pz - n.c.z) : n.homeYaw;
      let dy = want - n.c.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      n.c.yaw += dy * Math.min(1, dt * 4);
    }
    this.walkers.forEach((w, idx) => {
      w.c.visible = idx < active; if (!w.c.visible) return;
      const rd = ROADS[w.road], a = rd.pts[w.seg - 1], b = rd.pts[w.seg], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (w.pause > 0) { w.pause -= dt; w.c.speed = 0; }
      else {
        w.t += w.dir * w.speed * dt / L;
        if (w.t > 1) { if (w.seg < rd.pts.length - 1) { w.seg++; w.t = 0; } else { w.t = 1; w.dir = -1; w.pause = 2; } }
        if (w.t < 0) { if (w.seg > 1) { w.seg--; w.t = 1; } else { w.t = 0; w.dir = 1; w.pause = 2; } }
        w.c.speed = w.speed;
      }
      const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, off = rd.w / 2 + 0.9;
      const p = { x: a[0] + (b[0] - a[0]) * w.t - tz * w.side * off, z: a[1] + (b[1] - a[1]) * w.t + tx * w.side * off };
      pushOut(p, 0.35, w.c.y);
      w.c.x = p.x; w.c.z = p.z; w.c.y = groundAt(p.x, p.z, w.c.y + 1);
      const dP = Math.hypot(px - w.c.x, pz - w.c.z);
      const target = dP < 3.5 ? Math.atan2(px - w.c.x, pz - w.c.z) : Math.atan2(tx * w.dir, tz * w.dir);
      let dy = target - w.c.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; w.c.yaw += dy * Math.min(1, dt * 6);
      if (dP < 3.5 && w.pause <= 0 && performance.now() - w.said > 25000) { w.pause = 2.5; w.said = performance.now(); w.c.wave = 1.2; if (Math.random() < 0.6) bubble(w.c, pickOne(REACT[outfit])); }
    });
  }
  /** Was ein Passant sagt, wenn man ihn anspricht */
  chatter(c: Char, restored: ColorId[]): string {
    const d = districtAt(c.x, c.z).id, set = LINES[d] ?? LINES.weiss;
    const bunt = d === 'weiss' ? restored.length >= 3 : restored.includes(d as ColorId);
    return pickOne(bunt ? set.bunt : set.grau);
  }
  nearestWalker(x: number, z: number, r: number) { let best: Walker | null = null, bd = r; for (const w of this.walkers) { if (!w.c.visible) continue; const d = Math.hypot(w.c.x - x, w.c.z - z); if (d < bd) { bd = d; best = w; } } return best; }
}
const pickOne = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
