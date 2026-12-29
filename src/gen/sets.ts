import { dcos, dsin } from '../sim/dmath';
import type { Rng } from '../sim/rng';
import type { Kit, PropKind } from './kit';
import type { Tree } from './map';
import type { Theme } from './spec';

/** Big things to come across: every island has its own handful of them. */
export type SetKind = 'castle' | 'temple' | 'farm' | 'camp' | 'bones' | 'mushrooms' | 'crystals' | 'aqueduct' | 'harbour' | 'orchard' | 'totems' | 'bigtree' | 'pyramid' | 'avenue' | 'igloos' | 'mast' | 'herd' | 'shipwreck';

const SETS: Record<Theme, SetKind[]> = {
  meadow: ['farm', 'orchard', 'castle', 'camp', 'aqueduct', 'bigtree', 'harbour', 'mast', 'herd', 'shipwreck'],
  copper: ['farm', 'orchard', 'castle', 'camp', 'totems', 'mast', 'harbour', 'bigtree', 'herd', 'aqueduct'],
  desert: ['pyramid', 'bones', 'temple', 'camp', 'aqueduct', 'avenue', 'harbour', 'herd', 'shipwreck', 'mast'],
  frost: ['igloos', 'crystals', 'camp', 'castle', 'bones', 'mast', 'harbour', 'herd', 'shipwreck', 'avenue'],
  ember: ['bones', 'crystals', 'castle', 'totems', 'temple', 'camp', 'avenue', 'pyramid', 'mast'],
  blossom: ['temple', 'orchard', 'farm', 'harbour', 'camp', 'bigtree', 'aqueduct', 'herd', 'avenue'],
  jungle: ['temple', 'mushrooms', 'totems', 'harbour', 'bigtree', 'camp', 'bones', 'pyramid', 'shipwreck'],
  moor: ['castle', 'mushrooms', 'crystals', 'bones', 'camp', 'aqueduct', 'totems', 'herd', 'avenue'],
};
const FRUIT: Record<Theme, number> = { meadow: 2, copper: 0, desert: 6, frost: 3, ember: 5, blossom: 7, jungle: 6, moor: 2 };
const HERDS: Partial<Record<Theme, number>> = { meadow: 0, copper: 0, blossom: 0, moor: 0, frost: 1, desert: 2 };

export interface SetSite {
  rng: Rng;
  theme: Theme;
  kit: Kit;
  trees: Tree[];
  at(x: number, z: number): number;
  put(kind: PropKind, x: number, z: number, yaw: number, w: number, h: number, d: number, keep?: number): void;
  loose(kind: 'crate' | 'barrel' | 'bale' | 'sign', x: number, z: number, yaw: number, up?: number): void;
  /** Level ground out in the country with `r` metres round it, varying by at most `by`. */
  spot(r: number, by: number, high?: boolean): { x: number; z: number } | null;
  open(x: number, z: number, r: number): boolean;
  keep(x: number, z: number, r: number): void;
  tree(x: number, z: number, scale: number, kind: number): void;
}

/** Picks five or six different sets for this island and builds each once or twice. Returns what it built. */
export function placeSets(site: SetSite): SetKind[] {
  const { rng, theme } = site;
  const deck = SETS[theme].slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const built: SetKind[] = [];
  let kinds = 5 + Math.floor(rng.next() * 2);
  for (const kind of deck) {
    if (kinds === 0) break;
    const twice = built.length < 2 && kind !== 'castle' && kind !== 'pyramid' && kind !== 'bigtree' && kind !== 'aqueduct';
    let made = 0;
    for (let i = 0; i < (twice ? 2 : 1); i++) if (BUILD[kind](site)) made++;
    if (!made) continue;
    built.push(kind);
    kinds--;
  }
  return built;
}

const around = (n: number, turn: number, r: number, c: { x: number; z: number }, each: (x: number, z: number, a: number, i: number) => void): void => {
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * 6.283185307179586;
    each(c.x + dsin(a) * r, c.z + dcos(a) * r, a, i);
  }
};

const BUILD: Record<SetKind, (s: SetSite) => boolean> = {
  castle({ rng, put, spot, keep, loose }) {
    const c = spot(21, 8, true);
    if (!c) return false;
    const turn = rng.range(0, 1.57);
    put('tower', c.x, c.z, turn, 9, rng.range(22, 27), 9);
    const R = 15;
    const gate = Math.floor(rng.next() * 4);
    around(4, turn + 0.7854, R * 1.4142, c, (x, z, a) => put('tower', x, z, a, 5, rng.range(10, 14), 5, 3.5));
    around(4, turn, R, c, (x, z, a, i) => {
      // Four walls, one of them with a way in.
      if (i !== gate) return put('rampart', x, z, a, R * 2 - 4.5, 5.5, 1.6, 1);
      for (const s of [-1, 1]) put('rampart', x + dcos(a) * s * 9, z - dsin(a) * s * 9, a, 7.5, 5.5, 1.6, 1);
    });
    for (let i = 0; i < 5; i++) loose(i % 2 ? 'barrel' : 'crate', c.x + dsin(turn + i) * 8.5, c.z + dcos(turn + i) * 8.5, i);
    keep(c.x, c.z, 23);
    return true;
  },
  temple({ rng, theme, put, spot, keep }) {
    const c = spot(17, 5, true);
    if (!c) return false;
    const a = rng.range(0, 6.28);
    put('temple', c.x, c.z, a, 13, theme === 'blossom' ? 6 : 7.5, 18, 12);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const [f, l] = [13 + i * 4.5, s * 4.6];
      put(theme === 'blossom' ? 'lamp' : 'column', c.x + dsin(a) * f + dcos(a) * l, c.z + dcos(a) * f - dsin(a) * l, a, 1, rng.range(2.2, 4.6), 1, 1.2);
    }
    keep(c.x, c.z, 14);
    return true;
  },
  farm({ rng, theme, put, spot, keep, loose, open }) {
    const c = spot(17, 5);
    if (!c) return false;
    const a = rng.range(0, 6.28);
    const to = (r: number, f: number): [number, number] => [c.x + dcos(a) * r + dsin(a) * f, c.z - dsin(a) * r + dcos(a) * f];
    const [bx, bz] = to(-10, 0);
    put('house', bx, bz, a, 9.5, 5.4, 7.5);
    const [mx, mz] = to(-11, -14);
    if (open(mx, mz, 4)) put('windmill', mx, mz, a, 6.4, rng.range(13, 16), 6);
    for (const f of [-12, 12, 36]) {
      const [x, z] = to(9, f);
      if (open(x, z, 9)) put('field', x, z, a, 17, 1, 20, 9);
    }
    for (let i = 0; i < 5; i++) {
      const [x, z] = to(-8 + rng.range(-3, 3), 9 + i * 4);
      if (open(x, z, 2)) put('stack', x, z, i, 2.6, rng.range(2, 2.9), 2.6);
    }
    for (let i = 0; i < 4; i++) loose(theme === 'blossom' ? 'barrel' : 'bale', ...to(-3 + rng.range(-1, 1), rng.range(-7, 7)), rng.range(0, 3));
    keep(c.x, c.z, 17);
    return true;
  },
  camp({ rng, kit, at, put, spot, keep, loose }) {
    const c = spot(12, 4);
    if (!c) return false;
    kit.add({ kind: 'fire', x: c.x, z: c.z, y: at(c.x, c.z), yaw: 0, w: 2, h: 1, d: 2, seed: rng.next() });
    around(5, rng.range(0, 6.28), 8.5, c, (x, z, a, i) => (i === 4 ? put('flag', x, z, a, 1, 7, 1, 1) : put('tent', x, z, a + 3.1416, rng.range(3.4, 4.6), rng.range(2.4, 3), rng.range(4, 5))));
    for (let i = 0; i < 4; i++) loose(i % 2 ? 'crate' : 'barrel', c.x + rng.range(-5, 5), c.z + rng.range(-5, 5), rng.range(0, 3));
    keep(c.x, c.z, 13);
    return true;
  },
  bones({ rng, put, spot, keep }) {
    // Big enough to ride through, nose to tail
    const c = spot(17, 6);
    if (!c) return false;
    put('ribs', c.x, c.z, rng.range(0, 6.28), 11, rng.range(8.5, 11), 26, 15);
    keep(c.x, c.z, 15);
    return true;
  },
  mushrooms({ rng, put, spot, open }) {
    const c = spot(14, 9);
    if (!c) return false;
    for (let i = 0, made = 0; i < 60 && made < 13; i++) {
      const [x, z] = [c.x + rng.range(-24, 24), c.z + rng.range(-24, 24)];
      const h = rng.range(4, 13);
      if (!open(x, z, 2.5)) continue;
      put('mushroom', x, z, rng.range(0, 6.28), h * rng.range(0.7, 0.95), h, 1, 2.6);
      made++;
    }
    return true;
  },
  crystals({ rng, put, spot, open }) {
    const c = spot(11, 9);
    if (!c) return false;
    for (let i = 0, made = 0; i < 50 && made < 11; i++) {
      const [x, z] = [c.x + rng.range(-19, 19), c.z + rng.range(-19, 19)];
      const w = rng.range(1.2, 3.4);
      if (!open(x, z, w)) continue;
      put('crystal', x, z, rng.range(0, 6.28), w, w * rng.range(2.2, 3.4), w, w + 0.8);
      made++;
    }
    return true;
  },
  aqueduct({ rng, kit, at, spot, open, keep }) {
    // A long row of arches striding over whatever is there. You ride underneath.
    for (let tries = 0; tries < 14; tries++) {
      const c = spot(4, 5);
      if (!c) return false;
      const a = rng.range(0, 6.28);
      const [dx, dz] = [dsin(a) * 13, dcos(a) * 13];
      const piers: { x: number; z: number; y: number }[] = [];
      for (let i = 0; i < 13; i++) {
        const [x, z] = [c.x + dx * i, c.z + dz * i];
        if (!open(x, z, 2)) break;
        piers.push({ x, z, y: at(x, z) });
      }
      if (piers.length < 6) continue;
      const lo = Math.min(...piers.map((p) => p.y));
      const top = Math.max(...piers.map((p) => p.y)) + 10;
      if (top - lo > 30) continue;
      const gone = 2 + Math.floor(rng.next() * (piers.length - 3)); // one arch has fallen in
      piers.forEach((p, i) => {
        kit.add({ kind: 'aqueduct', x: p.x, z: p.z, y: p.y, yaw: a, w: 2.4, h: top - p.y, d: i === piers.length - 1 || i === gone ? 0 : 13, seed: rng.next() });
        keep(p.x, p.z, 3);
      });
      return true;
    }
    return false;
  },
  harbour({ rng, kit, at, put, open, loose, keep, spot }) {
    for (let tries = 0; tries < 60; tries++) {
      const c = spot(5, 3.5);
      if (!c) return false;
      const a = rng.range(0, 6.28);
      const [dx, dz] = [dsin(a), dcos(a)];
      let k = 0;
      while (k < 60 && at(c.x + dx * k, c.z + dz * k) > 1.8) k += 2;
      if (k >= 60) continue;
      const [sx, sz] = [c.x + dx * (k - 3), c.z + dz * (k - 3)];
      const y = Math.max(2, Math.min(4, at(sx, sz)));
      if (at(sx, sz) > 5) continue;
      let wet = true;
      for (let f = 12; f <= 52; f += 5) wet &&= at(sx + dx * f, sz + dz * f) < -1 && at(sx + dx * f + dz * 9, sz + dz * f - dx * 9) < -1 && at(sx + dx * f - dz * 9, sz + dz * f + dx * 9) < -1;
      if (!wet || !open(sx, sz, 3)) continue;
      for (let i = 0; i < 9; i++) {
        const [x, z] = [sx + dx * (i * 4 + 2), sz + dz * (i * 4 + 2)];
        kit.obstacles.push({ kind: 'deck', x, z, y: y - 0.22, hx: 2, hy: 0.28, hz: 2.1, yaw: a, pitch: 0, breakable: false, look: 'bridge' });
        kit.add({ kind: 'catwalk', x, z, y, yaw: a, w: 4, h: 0, d: 4, seed: i });
      }
      for (let i = 0; i < 4; i++) {
        const [f, l] = [rng.range(10, 32), (i % 2 ? 1 : -1) * rng.range(5.5, 9)];
        kit.add({ kind: 'boat', x: sx + dx * f + dz * l, z: sz + dz * f - dx * l, y: 0, yaw: a + rng.range(-0.4, 0.4), w: 2.6, h: rng.range(5, 9), d: rng.range(6, 8.5), seed: rng.next() });
      }
      for (const s of [-1, 1]) {
        const [x, z] = [sx - dx * 9 + dz * s * 7, sz - dz * 9 - dx * s * 7];
        if (open(x, z, 4)) put(s > 0 ? 'house' : 'stall', x, z, a, s > 0 ? 6.5 : 4.6, s > 0 ? 3.6 : 2.6, s > 0 ? 5.5 : 2.4);
      }
      for (let i = 0; i < 5; i++) loose(i % 2 ? 'crate' : 'barrel', sx - dx * 5 + rng.range(-4, 4), sz - dz * 5 + rng.range(-4, 4), rng.range(0, 3));
      keep(sx, sz, 7);
      return true;
    }
    return false;
  },
  orchard({ rng, theme, spot, open, tree }) {
    const c = spot(16, 6);
    if (!c) return false;
    const a = rng.range(0, 6.28);
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const [r, f] = [i * 7, j * 6];
      const [x, z] = [c.x + dcos(a) * r + dsin(a) * f, c.z - dsin(a) * r + dcos(a) * f];
      if (open(x, z, 1.6)) tree(x, z, rng.range(0.95, 1.15), FRUIT[theme]);
    }
    return true;
  },
  totems({ rng, put, spot, keep }) {
    const c = spot(11, 5, true);
    if (!c) return false;
    around(7, rng.range(0, 6.28), 9, c, (x, z, a) => put('totem', x, z, a + 3.1416, 1.7, rng.range(5, 10), 1.7, 1.6));
    keep(c.x, c.z, 10);
    return true;
  },
  bigtree({ rng, put, spot, keep }) {
    const c = spot(9, 5, true);
    if (!c) return false;
    put('bigtree', c.x, c.z, rng.range(0, 6.28), 5, rng.range(24, 32), 5, 8);
    keep(c.x, c.z, 9);
    return true;
  },
  pyramid({ rng, put, spot, keep }) {
    const c = spot(19, 7);
    if (!c) return false;
    const w = rng.range(26, 32);
    put('pyramid', c.x, c.z, rng.range(0, 1.57), w, w * 0.62, w, w * 0.72);
    keep(c.x, c.z, w * 0.75);
    return true;
  },
  avenue({ rng, put, spot, open, keep }) {
    // Two rows of standing giants with a way between them
    const c = spot(9, 5);
    if (!c) return false;
    const a = rng.range(0, 6.28);
    for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) {
      const [x, z] = [c.x + dsin(a) * i * 9 + dcos(a) * s * 6, c.z + dcos(a) * i * 9 - dsin(a) * s * 6];
      if (open(x, z, 1.5)) put('obelisk', x, z, a, 1.8, rng.range(8, 12), 1.8, 1.6);
    }
    keep(c.x, c.z, 6);
    return true;
  },
  igloos({ rng, put, spot, keep }) {
    const c = spot(13, 4);
    if (!c) return false;
    around(5, rng.range(0, 6.28), 9.5, c, (x, z, a, i) => (i < 4 ? put('igloo', x, z, a + 3.1416, rng.range(4.6, 6.4), rng.range(2.5, 3.2), 5) : put('snowman', x, z, a + 3.1416, 1.7, 2.6, 1.7)));
    put('snowman', c.x, c.z, rng.range(0, 6.28), 1.9, 3, 1.9);
    keep(c.x, c.z, 13);
    return true;
  },
  mast({ rng, put, spot, keep }) {
    const c = spot(5, 4, true);
    if (!c) return false;
    put('mast', c.x, c.z, rng.range(0, 1.57), 5, rng.range(32, 42), 5, 5);
    put('hut', c.x + 7, c.z + 2, 0, 4.4, 2.6, 6);
    keep(c.x, c.z, 6);
    return true;
  },
  herd({ rng, theme, put, spot, open }) {
    const c = spot(12, 8);
    if (!c) return false;
    for (let i = 0; i < 9; i++) {
      const [x, z] = [c.x + rng.range(-15, 15), c.z + rng.range(-15, 15)];
      const kind = HERDS[theme] ?? 0;
      if (open(x, z, 1.4)) put('animal', x, z, rng.range(0, 6.28), 1.1, kind === 2 ? 2.3 : 1.3, kind, 1.3);
    }
    return true;
  },
  shipwreck({ rng, at, put, open, keep }) {
    for (let tries = 0; tries < 700; tries++) {
      const [x, z] = [rng.range(-460, 460), rng.range(-460, 460)];
      const y = at(x, z);
      if (y < 1 || y > 3.4 || !openish(open, x, z)) continue;
      const a = rng.range(0, 6.28);
      // Bow on the beach, stern in the surf
      if (at(x - dsin(a) * 13, z - dcos(a) * 13) > 0.4 || at(x + dsin(a) * 8, z + dcos(a) * 8) > 6) continue;
      put('ship', x, z, a, 7, 6.5, 21, 10);
      keep(x, z, 11);
      return true;
    }
    return false;
  },
};
/** Beaches lie too low for the usual test, so look a little further inland as well. */
const openish = (open: SetSite['open'], x: number, z: number): boolean => open(x, z, 4) || open(x + 6, z, 4) || open(x, z + 6, 4) || open(x - 6, z, 4) || open(x, z - 6, 4);
