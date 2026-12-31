import type { Prop } from '../kit';
import type { Look } from '../looks';
import type { MapData } from '../map';
import { datan2, dcos, dpow, dsin } from '../../sim/dmath';
import { noise2 } from '../../sim/rng';
import type { P3, Shapes } from './shapes';

const BONE = '#fff3dc';
const INK = '#2c2433';
const ORANGE = '#ff6a2b';
const TEAL = '#1d9a93';
const WOOD = '#9a6a48';
const PLANK = '#b98355';

const PI = 3.141592653589793;
const sq = (x: number): number => x * x;
const hyp = (a: number, b: number): number => Math.sqrt(a * a + b * b);
/** How wide a galleon is, from stern (0) to bow (1), as a part of her width. */
export const beamOf = (t: number): number => (t > 0.62 ? Math.sqrt(Math.max(0, 1 - sq((t - 0.62) / 0.42))) : 0.93 + t * 0.11);

/** Builds the big set pieces, those at the start and the goal, and what carries you over a shortcut. */
export function drawSet(p: Prop, look: Look, map: MapData, m: Shapes, lit: Shapes, ground: (x: number, z: number) => number): void {
  const { w, h, d } = p;
  const home = look.homes;
  const rnd = (salt: number): number => (((p.seed * 7919.7 + salt * 0.6180339) % 1) + 1) % 1;
  const pick = <T>(list: readonly T[], salt = 0): T => list[Math.floor(rnd(salt + 31) * list.length)];
  const around = (n: number, each: (s: number, c: number, a: number, i: number) => void, turn = 0): void => {
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * PI * 2;
      each(dsin(a), dcos(a), a, i);
    }
  };
  /** Ground height, relative to the prop, below a point in its own frame. */
  const [c, s] = [dcos(p.yaw), dsin(p.yaw)];
  const under = (x: number, z: number): number => ground(p.x + c * x + s * z, p.z - s * x + c * z) - p.y;

  switch (p.kind) {
    case 'rampart': {
      m.paint(home.stone, 0.09);
      const n = Math.max(3, Math.round(w / 2.6));
      m.block(0, h / 2 - 0.75, 0, w, h + 1.5, d).soft();
      for (let r = 0; r < 4; r++) for (let i = 0; i < n; i++) m.box(-w / 2 + ((i + 0.5) * w) / n, -1.5 + ((r + 0.5) * (h + 1.5)) / 4, 0, w / n - 0.04, (h + 1.5) / 4 - 0.04, d * (r % 2 ? 1 : 0.95));
      m.hard().box(0, h + 0.1, 0, w, 0.25, d * 1.25);
      for (let i = 0; i < n; i++) m.box(-w / 2 + ((i + 0.5) * w) / n, h + 0.65, d * 0.5, (w / n) * 0.55, 0.9, 0.4);
      break;
    }
    case 'temple': {
      const pagoda = home.shape === 'pagoda';
      m.paint(home.stone, 0.06);
      for (let i = 0; i < 3; i++) m.box(0, -1.1 + i * 0.12, 0, w + 2.2 - i * 0.7, 2.4, d + 2.2 - i * 0.7);
      m.paint(home.wall[0], 0.05).box(0, h / 2, -d * 0.04, w * 0.6, h, d * 0.66);
      m.soft().paint(INK).box(0, 1.9, d * 0.29 + 0.03, 1.9, 3.6, 0.12).hard();
      lit.paint(home.glow, 0.05).box(0, 1.7, d * 0.29 + 0.1, 1.5, 3.2, 0.06);
      const column = (x: number, z: number): void => {
        m.paint(pagoda ? home.trim : home.wall[2], 0.05).cyl(x, 0.2, z, 0.55, 0.45, h - 0.5, 8, false);
        m.paint(home.stone, 0.05).box(x, 0.3, z, 1.35, 0.45, 1.35).soft().box(x, h - 0.25, z, 1.35, 0.45, 1.35).hard();
      };
      for (const a of [-1, 1]) for (let i = 0; i < 5; i++) column(a * w * 0.44, (i / 4 - 0.5) * d * 0.9);
      for (const f of [-1, 1]) for (const a of [-1, 1]) column(a * w * 0.15, f * d * 0.45);
      m.paint(home.stone, 0.05).box(0, h + 0.3, 0, w + 0.9, 0.8, d + 0.9);
      if (pagoda) {
        // Three roofs, each smaller than the last
        for (let i = 0; i < 3; i++) {
          const k = 1 - i * 0.26;
          m.paint(home.roof[i % home.roof.length], 0.07).cyl(0, h + 0.6 + i * 3.1, 0, w * 0.86 * k, w * 0.42 * k, 2, 4, true, PI / 4);
          m.paint(home.trim).box(0, h + 2.9 + i * 3.1, 0, w * 0.52 * k, 1.5, w * 0.52 * k);
          for (const a of [-1, 1]) for (const f of [-1, 1]) lit.paint(home.glow, 0.04).box(a * w * 0.56 * k, h + 0.1 + i * 3.1, f * w * 0.56 * k, 0.4, 0.6, 0.4);
        }
        m.paint(home.trim).cyl(0, h + 9.2, 0, 0.35, 0.05, 3.4, 6);
      } else {
        // The gable faces the way in
        m.paint(home.roof[0], 0.07);
        for (const a of [-1, 1]) m.box(a * w * 0.27, h + 1.75, 0, w * 0.6, 0.4, d + 1.6, 0, 0, -a * 0.36);
        m.paint(home.wall[1], 0.04);
        for (const f of [-1, 1]) for (let i = 0; i < 4; i++) m.box(0, h + 0.9 + i * 0.52, f * d * 0.46, w * (0.88 - i * 0.22), 0.52, 0.5);
      }
      break;
    }
    case 'field': {
      // Rows of something to eat, following the ground
      const crop = pick([['#e4bf5a', '#f0d078'], [look.leaves[0], look.leaves[1]], ['#d8a43c', look.leaves[2]]], 1);
      m.soft();
      const rows = Math.round(w / 1.5);
      const cols = 9;
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        const x = -w / 2 + (i + 0.5) * 1.5;
        const z = -d / 2 + ((j + 0.5) * d) / cols;
        const y = under(x, z);
        if (Math.abs(y) > 4) continue;
        const tall = 0.55 + noise2(i * 3.1, j * 2.7, 8) * 0.55;
        const tip = datan2(under(x, z + 1) - under(x, z - 1), 2);
        m.paint(crop[(i + j) % 2], 0.12).box(x, y + tall / 2 - 0.12, z, 0.62, tall, d / cols - 0.1, 0, -tip);
        if (j % 2 === 0) m.paint(look.dirt[0], 0.08).box(x + 0.75, y + 0.02, z + d / cols / 2, 0.7, 0.12, (d / cols) * 2, 0, -tip);
      }
      m.hard().paint(WOOD);
      m.box(0, 1.1, 0, 0.16, 2.6, 0.16).box(0, 1.8, 0, 1.9, 0.14, 0.14);
      m.paint(ORANGE).box(0, 1.55, 0, 0.8, 0.95, 0.35);
      m.paint('#e2bd62').rock(0, 2.45, 0, 0.32, 0.34, 0.32, 0, 3, 0.2);
      m.paint(INK).cyl(0, 2.65, 0, 0.55, 0.5, 0.08, 8).cyl(0, 2.7, 0, 0.3, 0.24, 0.35, 8);
      break;
    }
    case 'stack':
      m.paint('#e2bd62', 0.09).cyl(0, -0.3, 0, w * 0.48, w * 0.52, h * 0.5, 9, false).cyl(0, h * 0.5 - 0.32, 0, w * 0.54, 0, h * 0.62, 9);
      m.paint(WOOD).cyl(0, h * 0.9, 0, 0.07, 0.05, 0.9, 5);
      break;
    case 'tent': {
      const cloth = pick([[ORANGE, BONE], [TEAL, BONE], ['#3a6fe0', BONE], ['#c9402c', '#ffb534'], ['#e8b24a', '#7a4a3a']], 2);
      m.hull([-1, 1].flatMap((f) => [[-w / 2, -0.4, (f * d) / 2], [w / 2, -0.4, (f * d) / 2], [0, h, (f * d) / 2]])).soft();
      for (const a of [-1, 1]) for (let i = 0; i < 4; i++) {
        const l = hyp(w / 2, h);
        m.paint(cloth[i % 2], 0.04).box((a * w) / 4, h / 2, -d / 2 + ((i + 0.5) * d) / 4, 0.09, l, d / 4, 0, 0, a * datan2(w / 2, h));
      }
      m.tri(-w / 2, 0, -d / 2 + 0.05, 0, h, -d / 2 + 0.05, w / 2, 0, -d / 2 + 0.05);
      lit.paint(home.glow, 0.05).tri(-w * 0.36, 0, d / 2 - 0.5, w * 0.36, 0, d / 2 - 0.5, 0, h * 0.8, d / 2 - 0.5);
      m.paint(WOOD);
      for (const f of [-1, 1]) m.cyl(0, 0, (f * d) / 2, 0.07, 0.06, h + 0.5, 5);
      break;
    }
    case 'ribs': {
      const bone = look.lava ? '#cbb9ae' : '#f4ead6';
      m.paint(bone, 0.05);
      // Backbone
      for (let i = 0; i < 13; i++) {
        const t = i / 12;
        m.rock(0, h * (0.98 - Math.abs(t - 0.4) * 0.55) + dsin(i * 2) * 0.05, (t - 0.5) * d - d * 0.06, 0.62, 0.5, 0.95, 0, i, 0.5);
      }
      for (let i = 0; i < 6; i++) {
        const z = (i / 5 - 0.5) * d * 0.72 - d * 0.1;
        const k = 1 - Math.abs(i - 2) * 0.07;
        const top = h * (0.98 - Math.abs(i / 5 - 0.42) * 0.42);
        for (const a of [-1, 1]) {
          const q: [number, number][] = [[0, top], [a * w * 0.3 * k, top * 0.95], [a * w * 0.48 * k, top * 0.66], [a * w * 0.52 * k, top * 0.3], [a * w * 0.44 * k, -0.8]];
          for (let j = 0; j < 4; j++) m.beam(q[j][0], q[j][1], z, q[j + 1][0], q[j + 1][1], z + 0.1, 0.66 - j * 0.08);
        }
      }
      // The skull lies where it fell
      m.rock(w * 0.42, 1.5, d * 0.42, 1.9, 1.6, 2, 0.3, 7, 0.35).rock(w * 0.42 + 0.5, 0.8, d * 0.42 + 2.3, 1.1, 0.8, 1.5, 0.3, 9, 0.5);
      m.soft().paint(INK).rock(w * 0.42 - 0.8, 1.9, d * 0.42 + 1.5, 0.5, 0.5, 0.4, 0.3, 2, 0.1).rock(w * 0.42 + 1.4, 1.9, d * 0.42 + 1.1, 0.45, 0.5, 0.4, 0.3, 3, 0.1);
      break;
    }
    case 'mushroom': {
      const cap = pick(look.flowers.concat(['#e2503c', '#c9623a']), 3);
      m.paint('#f3e8d4', 0.05).cyl(0, -1, 0, w * 0.15, w * 0.1, h * 0.45 + 1, 8, false).cyl(0, h * 0.45, 0, w * 0.1, w * 0.12, h * 0.35, 8, false);
      m.soft().paint('#e8d6bb', 0.06).cyl(0, h * 0.72, 0, w * 0.47, w * 0.5, 0.12, 11).hard();
      m.paint(cap, 0.06).cyl(0, h * 0.73, 0, w * 0.52, w * 0.42, h * 0.1, 11, false).cyl(0, h * 0.83, 0, w * 0.42, w * 0.2, h * 0.11, 11, false).cyl(0, h * 0.94, 0, w * 0.2, 0, h * 0.05, 11);
      m.soft().paint(BONE, 0.02);
      around(6, (a, b, _t, i) => m.rock(a * w * (0.24 + (i % 2) * 0.13), h * (i % 2 ? 0.84 : 0.92), b * w * (0.24 + (i % 2) * 0.13), w * 0.055, w * 0.03, w * 0.055, 0, i, 0.1), p.seed * 6);
      break;
    }
    case 'crystal': {
      const hue = look.lava ? ['#ff8a3d', '#ffb347'] : pick([['#8fe3f2', '#c6f4fb'], ['#b99cf0', '#dcc9ff'], ['#8ff0cf', '#cffbe9']], 4);
      const shard = (x: number, z: number, r: number, tall: number, lean: number, turn: number, i: number): void => {
        const [tx, tz] = [x + dsin(turn) * lean * tall, z + dcos(turn) * lean * tall];
        const n = 6;
        const at = (q: number, f: number, y: number): [number, number, number] => [x + (tx - x) * f + dsin(q) * r * (1 - f * 0.25), y, z + (tz - z) * f + dcos(q) * r * (1 - f * 0.25)];
        m.hull([[tx, tall, tz], ...Array.from({ length: n * 2 }, (_, k) => at((k / n) * PI * 2, k < n ? 0 : 0.75, k < n ? -1 : tall * 0.75))]);
        for (let k = 0; k < n; k++) {
          const [a, b] = [(k / n) * PI * 2, ((k + 1) / n) * PI * 2];
          const [A, B, C, D] = [at(a, 0, -1), at(b, 0, -1), at(b, 0.75, tall * 0.75), at(a, 0.75, tall * 0.75)];
          (k % 3 === i % 3 ? lit : m).paint(hue[k % 2], 0.09).quad(A, B, C, D);
          m.paint(hue[1], 0.08).tri(...D, ...C, tx, tall, tz);
        }
      };
      shard(0, 0, w * 0.42, h, 0.08, p.seed * 6, 0);
      around(4, (a, b, t, i) => shard(a * w * 0.5, b * w * 0.5, w * (0.16 + rnd(i) * 0.12), h * (0.3 + rnd(i + 5) * 0.32), 0.35, t, i + 1), p.seed * 9);
      m.paint(look.rock[1], 0.1);
      around(5, (a, b, _t, i) => m.rock(a * w * 0.62, 0, b * w * 0.62, w * 0.24, w * 0.16, w * 0.22, i, i, 0.3), 1);
      break;
    }
    case 'aqueduct': {
      m.paint(home.stone, 0.09);
      const n = Math.max(3, Math.ceil((h + 2) / 2.2));
      m.block(0, h / 2 - 1, 0, w, h + 2, w).soft();
      for (let i = 0; i < n; i++) m.box(0, -2 + ((i + 0.5) * (h + 2)) / n, 0, w * (i % 2 ? 1 : 0.94), (h + 2) / n - 0.04, w * (i % 2 ? 0.94 : 1));
      m.hard();
      m.box(0, h + 0.2, 0, w * 1.25, 0.5, w * 1.25);
      if (d > 0) {
        // A half circle of blocks to the next pier, and the channel on top
        const r = d / 2 - w * 0.45;
        for (let i = 0; i < 9; i++) {
          const a = ((i + 0.5) / 9) * PI;
          m.box(0, h - r + dsin(a) * r + 0.2, d / 2 - dcos(a) * r, w * 0.85, 0.95, (PI * r) / 9 + 0.12, 0, -(PI / 2 - a));
        }
        m.box(0, h + 0.9, d / 2, w * 0.92, 1, d);
        for (const a of [-1, 1]) m.box(a * w * 0.42, h + 1.7, d / 2, 0.35, 0.7, d);
        m.soft().paint(look.water).box(0, h + 1.5, d / 2, w * 0.6, 0.15, d);
      } else {
        m.box(0, h + 0.8, 0.5, w * 0.8, 0.8, 1.6, 0, 0.1).rock(w, 0.2, w * 1.4, 1.1, 0.7, 0.8, 1, p.seed * 9, 0.8).rock(-w * 0.8, 0.1, w * 1.8, 0.8, 0.6, 1, 2, p.seed * 7, 0.8);
      }
      break;
    }
    case 'boat': {
      const hull = pick([ORANGE, TEAL, '#e5383f', '#3a6fe0', BONE], 5);
      const ring = (z: number, k: number, y: number): [number, number, number][] => [[-w * 0.5 * k, y, z], [-w * 0.3 * k, -0.4, z], [w * 0.3 * k, -0.4, z], [w * 0.5 * k, y, z]];
      const cut = [ring(-d / 2, 0.75, 1.1), ring(-d * 0.15, 1, 0.9), ring(d * 0.2, 0.92, 1), ring(d / 2, 0.06, 1.6)];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m.paint(j === 1 ? INK : hull, 0.05).quad(cut[i][j], cut[i][j + 1], cut[i + 1][j + 1], cut[i + 1][j]);
      m.paint(hull).quad(cut[0][3], cut[0][2], cut[0][1], cut[0][0]);
      for (let i = 0; i < 3; i++) m.hull([...cut[i], ...cut[i + 1]]);
      m.soft().paint(PLANK, 0.06).box(0, 0.72, -d * 0.12, w * 0.82, 0.1, d * 0.68).hard();
      m.paint(WOOD).cyl(0, 0.6, d * 0.05, 0.11, 0.07, h, 6).beam(0, 1.6, d * 0.05, 0, 1.7, -d * 0.42, 0.1);
      if (p.seed > 0.4) {
        // A sail, a little out so the wind has it
        const [a, b, e]: [number, number, number][] = [[0.05, h * 0.96, d * 0.04], [0.55, 1.8, -d * 0.4], [0.05, 1.8, d * 0.04]];
        m.soft().paint(pick([BONE, '#ffb534', '#ffd9c2'], 6), 0.03).tri(...a, ...b, ...e);
        m.tri(...a, ...e, ...b);
      } else m.paint(BONE).box(0, 1.5, -d * 0.2, w * 0.5, 1.5, d * 0.25).paint(hull).box(0, 2.35, -d * 0.2, w * 0.6, 0.2, d * 0.3);
      break;
    }
    case 'ship': {
      // What the sea left of a big one, lying on its side
      m.frame(p.x, p.y - 0.5, p.z, p.yaw);
      const list = 0.28;
      const [cl, sl] = [dcos(list), dsin(list)];
      const tip = (x: number, y: number, z: number): [number, number, number] => [x * cl - y * sl, x * sl + y * cl, z];
      const n = 11;
      m.paint('#7a5540', 0.1);
      const rib = (i: number): number[][] => {
        const t = i / (n - 1);
        const k = dsin(Math.min(1, t * 1.25 + 0.28) * PI * 0.5) * (t > 0.7 ? 1 - sq((t - 0.7) / 0.3) * 0.9 : 1);
        const z = (t - 0.5) * d;
        return [[-0.5 * k, 1], [-0.46 * k, 0.45], [-0.2 * k, 0.02], [0.2 * k, 0.02], [0.46 * k, 0.45], [0.5 * k, 1]].map(([x, y]) => tip(x * w, y * h * (1 + (t > 0.75 ? (t - 0.75) * 1.2 : 0)), z));
      };
      for (let i = 0; i < n; i++) {
        const q = rib(i);
        m.paint('#5e4032', 0.08);
        for (let j = 0; j < 5; j++) m.beam(q[j][0], q[j][1], q[j][2], q[j + 1][0], q[j + 1][1], q[j + 1][2], 0.3);
        if (i === n - 1) break;
        const r = rib(i + 1);
        for (let j = 0; j < 5; j++) {
          // Planks missing here and there
          if (noise2(i * 1.7, j * 2.3, Math.floor(p.seed * 99)) > (j === 0 || j === 4 ? 0.52 : 0.78)) continue;
          m.paint(j % 2 ? '#8a6047' : '#7a5540', 0.1).quad(q[j], q[j + 1], r[j + 1], r[j]);
          m.quad(r[j], r[j + 1], q[j + 1], q[j]);
          m.plate(q[j], q[j + 1], r[j + 1], r[j], 0.2);
        }
      }
      const [mx, my] = tip(0, h * 1.9, 0);
      m.paint('#6e4d3a').beam(0, 0.4, 0, mx, my, 0.4, 0.42).beam(mx * 0.75 - 2.4, my * 0.78 - 0.8, 0.3, mx * 0.75 + 2.4, my * 0.78 + 0.8, 0.3, 0.2);
      m.soft().paint(BONE, 0.08).box(mx * 0.75, my * 0.6, 0.35, 3.2, 2.6, 0.06, 0, 0, list + 0.1);
      break;
    }
    case 'rail': {
      m.soft().paint(WOOD, 0.08);
      for (const a of [-1, 1]) {
        const x = (a * w) / 2;
        m.beam(x, 0.95 - (h * d) / 2, -d / 2, x, 0.95 + (h * d) / 2, d / 2, 0.14).beam(x, 0.5 - (h * d) / 2, -d / 2, x, 0.5 + (h * d) / 2, d / 2, 0.1);
        m.box(x, 0.45, 0, 0.16, 1.25, 0.16);
      }
      break;
    }
    case 'legs': {
      // Holds a deck up, however high it is
      m.paint(WOOD, 0.08);
      const foot = Math.max(-h - 1, -p.y - 6);
      const out = 1 + Math.min(0.5, -foot * 0.012);
      for (const a of [-1, 1]) m.beam(a * w * 0.44, 0, 0, a * w * 0.44 * out, foot, 0, 0.5);
      const floors = Math.max(1, Math.round(-foot / 6));
      for (let i = 0; i < floors; i++) {
        const [y0, y1] = [(foot * i) / floors, (foot * (i + 1)) / floors];
        const [x0, x1] = [w * 0.44 * (1 + ((out - 1) * i) / floors), w * 0.44 * (1 + ((out - 1) * (i + 1)) / floors)];
        m.beam(-x0, y0, 0, x1, y1, 0, 0.22).beam(x0, y0, 0, -x1, y1, 0, 0.22).box(0, y0 - 0.1, 0, x0 * 2, 0.35, 0.35);
      }
      break;
    }
    case 'trunk': {
      // One length of a fallen giant: bark all round, worn flat where feet have crossed it
      const r = w / 2;
      const n = 9;
      const at = (i: number, f: number): [number, number, number] => {
        const a = (i / n) * PI * 2;
        const k = r * (1 + (noise2(i * 1.3, 5, 9) - 0.5) * 0.3);
        return [dsin(a) * k, Math.min(0, -r * 0.92 + dcos(a) * k) + f * h, f];
      };
      m.hull(Array.from({ length: n * 2 }, (_, i) => at(i % n, (i < n ? 1 : -1) * (d / 2 + 0.1))));
      for (let i = 0; i < n; i++) {
        const top = i === 0 || i === n - 1;
        m.paint(top ? '#a9825c' : i % 2 ? '#6b4a38' : '#7a5642', 0.1).quad(at(i, d / 2 + 0.1), at((i + 1) % n, d / 2 + 0.1), at((i + 1) % n, -d / 2 - 0.1), at(i, -d / 2 - 0.1));
      }
      if (p.seed > 0) {
        // Cut end, or torn-up roots
        const f = p.seed === 2 ? 1 : -1;
        const z = f * (d / 2 + 0.1);
        for (let i = 1; i < n - 1; i++) f > 0 ? m.paint('#c79a6b', 0.05).tri(...at(0, z), ...at(i, z), ...at(i + 1, z)) : m.paint('#c79a6b', 0.05).tri(...at(0, z), ...at(i + 1, z), ...at(i, z));
        if (f > 0) for (const a of [-1, 1]) for (let i = 0; i < 3; i++) m.paint('#5e4032', 0.1).beam(a * r * 0.8, -r - i * 0.5, z - 0.6, a * (r + 1.4 + i * 0.5), -r * 1.2 - i * 1.1 + 1, z + 1.2, 0.34);
      } else if (rnd(p.x) > 0.5) m.soft().paint(look.leaves[0], 0.1).rock(r * 0.8, -r, 0, 0.7, 0.5, 0.8, 0, 3);
      break;
    }
    case 'slab': {
      // What still stands of an old stone bridge
      m.paint(home.stone, 0.1);
      const n = Math.max(3, Math.round(w / 1.7));
      m.soft();
      for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) m.box(-w / 2 + ((i + 0.5) * w) / n, -0.3 + (j - 0.5) * (d / 2) * h, (j - 0.5) * (d / 2), w / n - 0.05, 0.62, d / 2 - 0.04);
      m.hard();
      const end = Math.floor(p.seed);
      for (const a of [-1, 1]) if (rnd(a + 3) > 0.35) m.box((a * w) / 2 - a * 0.3, 0.1 + rnd(a) * 0.35, rnd(a + 7) - 0.5, 0.6, 0.6 + rnd(a) * 0.9, d * 0.6);
      m.paint(look.rock[0], 0.1);
      const foot = Math.min(-2, -p.y - 6);
      if (end !== 0) {
        // Broken arch reaching for the next pier
        const f = end === 1 ? -1 : 1;
        for (let i = 0; i < 3; i++) m.box((rnd(i) - 0.5) * w * 0.4, -0.9 - i * 0.3, f * (d / 2 + 0.2 + i * 0.35), w * (0.7 - i * 0.18), 0.7, 0.9, (rnd(i + 3) - 0.5) * 0.3);
      }
      // One leg per slab, so you can see the water between them
      m.box(0, foot / 2 - 1, 0, w * 0.74, -foot - 0.6, d * 0.42).paint(home.stone, 0.1).box(0, -0.95, 0, w * 0.92, 0.7, d + 0.02);
      for (const f of [-1, 1]) m.box(0, -1.75, f * d * 0.24, w * 0.8, 1.1, d * 0.3, 0, f * 0.7);
      break;
    }
    case 'stairs': {
      m.world();
      const { road, roadY } = map;
      const [a, b] = p.span!;
      for (let i = a; i < b; i++) for (let k = 0; k < 4; k++) {
        const t = (k + 0.5) / 4;
        const x = road[i * 2] + (road[i * 2 + 2] - road[i * 2]) * t;
        const z = road[i * 2 + 1] + (road[i * 2 + 3] - road[i * 2 + 1]) * t;
        const y = roadY[i] + (roadY[i + 1] - roadY[i]) * t;
        const yaw = datan2(road[i * 2 + 2] - road[i * 2], road[i * 2 + 3] - road[i * 2 + 1]);
        m.paint(k % 2 ? home.stone : look.rock[1], 0.06).soft().box(x, y - 0.42 + (k % 2) * 0.03, z, w, 1, 1.02, yaw).hard();
        // Low walls stepping down either side
        if (k === 0) for (const e of [-1, 1]) m.paint(home.stone, 0.06).box(x + dcos(yaw) * e * (w / 2 + 0.4), y - 0.9, z - dsin(yaw) * e * (w / 2 + 0.4), 0.8, 3.4, 4.1, yaw);
      }
      break;
    }
    case 'hall': {
      // A temple you ride straight through
      const pagoda = home.shape === 'pagoda';
      const beam = pagoda ? home.trim : home.wall[2];
      for (const a of [-1, 1]) for (let i = 0; i < 7; i++) {
        const [x, z] = [(a * w) / 2, (i / 6 - 0.5) * d];
        m.paint(beam, 0.05).cyl(x, 0.4, z, 0.95, 0.75, h - 0.8, 9, false);
        m.paint(home.stone, 0.05).box(x, 0, z, 2.4, 1.4, 2.4).box(x, h - 0.3, z, 2.3, 0.7, 2.3);
        lit.paint(home.glow, 0.05).box(x - a * 1.2, 4.2, z, 0.4, 0.7, 0.4);
      }
      m.paint(home.stone, 0.05);
      for (const a of [-1, 1]) m.box((a * w) / 2, h + 0.5, 0, 2.6, 1, d + 3);
      for (const f of [-1, 1]) m.box(0, h + 0.5, (f * d) / 2, w + 2.6, 1, 2.6);
      m.paint(home.roof[0], 0.07);
      const tilt = pagoda ? 0.5 : 0.34;
      const side = (w / 2 + 2) / dcos(tilt);
      const steep = dsin(tilt) / dcos(tilt);
      for (const a of [-1, 1]) m.box((a * (w / 2 + 2)) / 2, h + 1 + (steep * (w / 2 + 2)) / 2, 0, side, 0.5, d + 5, 0, 0, -a * tilt);
      m.paint(home.trim).box(0, h + 1.3 + steep * (w / 2 + 2), 0, 0.8, 0.7, d + 5.6);
      m.paint(home.wall[1], 0.04);
      for (const f of [-1, 1]) for (let i = 0; i < 5; i++) m.box(0, h + 1.5 + i * 0.86, (f * d) / 2, (w + 1.5) * (0.84 - i * 0.18), 0.86, 0.6);
      break;
    }
    case 'gatehouse': {
      m.paint(home.stone, 0.09);
      for (const a of [-1, 1]) for (let i = 0; i < 5; i++) m.box(a * (w / 2 + 1), i * 2.05, 0, 2.2, 2, d);
      m.block(0, h + 1.6, 0, w + 4, 3, d + 0.3).soft();
      for (let i = 0; i < 7; i++) m.box(((i - 3) / 7) * (w + 4), h + 1.6, 0, (w + 4) / 7 - 0.05, 3, d + 0.3);
      m.hard();
      for (let i = 0; i < 6; i++) m.box(((i - 2.5) / 6) * (w + 4), h + 3.7, 0, ((w + 4) / 6) * 0.55, 1.2, d + 0.3);
      // The portcullis, pulled up out of the way
      m.block(0, h - 0.5, 0, w, 1.9, 0.22).soft().paint(INK, 0.05);
      for (let i = -4; i <= 4; i++) m.box((i * w) / 9, h - 0.5, 0, 0.22, 1.9, 0.22);
      m.box(0, h + 0.1, 0, w, 0.25, 0.25);
      for (const a of [-1, 1]) lit.paint('#ffb23a', 0.05).box(a * (w / 2 - 0.3), 4, d / 2 + 0.3, 0.45, 0.8, 0.45);
      break;
    }
    case 'barn': {
      // Open at the front, and big enough to park in
      const red = home.shape === 'flat' ? home.wall[1] : '#b0483a';
      const n = 12;
      for (const a of [-1, 1]) m.block(a * (w / 2 + 0.3), h / 2 - 0.7, 0, 0.4, h + 1.4, d);
      m.block(0, h / 2 - 0.7, -d / 2 - 0.3, w, h + 1.4, 0.4).soft();
      for (const a of [-1, 1]) for (let i = 0; i < n; i++) m.paint(red, 0.07).box(a * (w / 2 + 0.3), h / 2 - 0.7, -d / 2 + ((i + 0.5) * d) / n, 0.4, h + 1.4, d / n - 0.06);
      for (let i = 0; i < 9; i++) m.paint(red, 0.07).box(-w / 2 + ((i + 0.5) * w) / 9, h / 2 - 0.7, -d / 2 - 0.3, w / 9 - 0.05, h + 1.4, 0.4);
      m.hard();
      const rise = 4.6;
      const tilt = datan2(rise, w / 2 + 1);
      const side = hyp(rise, w / 2 + 1);
      for (const a of [-1, 1]) m.paint(home.roof[1], 0.08).box((a * (w / 2 + 1)) / 2, h + rise / 2 + 0.2, 0, side + 0.4, 0.4, d + 2.4, 0, 0, -a * tilt);
      for (const f of [-1, 1]) for (let i = 0; i < 5; i++) m.paint(red, 0.05).box(0, h + 0.45 + i * 0.88, (f * d) / 2, w * (0.93 - i * 0.19), 0.88, 0.4);
      m.paint(BONE, 0.03);
      for (const a of [-1, 1]) {
        m.box(a * (w / 2 + 0.3), h / 2, d / 2 + 0.1, 0.7, h, 0.5);
        // Doors swung wide
        m.paint(red, 0.05).box(a * (w / 2 + 2.6), h * 0.42, d / 2 + 0.7, 4.6, h * 0.84, 0.25, a * 0.35);
        m.soft().paint(BONE, 0.03).box(a * (w / 2 + 2.6), h * 0.42, d / 2 + 0.95, 5.6, 0.35, 0.12, a * 0.35, 0, a * 0.62).hard();
      }
      m.box(0, h + 0.1, d / 2 + 0.15, w + 1.4, 0.6, 0.5);
      m.paint(WOOD, 0.08);
      for (let i = 0; i < 5; i++) m.box(0, h - 0.2, (i / 4 - 0.5) * (d - 3), w, 0.45, 0.45);
      for (const a of [-1, 1]) for (let i = 0; i < 2; i++) lit.paint('#ffd27a', 0.04).box(a * (w / 2 - 0.4), 5, (i - 0.3) * d * 0.5, 0.4, 0.7, 0.4);
      m.paint('#e2bd62', 0.09);
      for (const a of [-1, 1]) m.box(a * (w / 2 - 0.9), 0.55, -d / 2 + 2, 1.6, 1.1, 2.6).box(a * (w / 2 - 0.9), 1.6, -d / 2 + 1.7, 1.5, 1, 1.6);
      break;
    }
    case 'galleon': {
      // Afloat, with `h` from the water to her deck
      const n = 14;
      const wide = beamOf;
      const rows: [number, number][] = [[-2.5, 0.3], [0, 0.72], [h * 0.5, 0.95], [h - 0.55, 1], [h + 0.9, 1.03]];
      const at = (i: number, r: number, side: number): [number, number, number] => {
        const t = i / n;
        const sheer = r === 4 ? (t > 0.72 ? sq((t - 0.72) / 0.28) * 2.4 : 0) : 0;
        return [(side * w * wide(t) * rows[r][1]) / 2, rows[r][0] + sheer, (t - 0.5) * d + (r < 2 ? (t - 0.5) * -3 : 0) + (t === 1 ? r * 0.8 : 0)];
      };
      const tones = ['#5e4032', '#7a5540', '#8a6047', ORANGE];
      const both = (i: number, r: number): P3[] => [at(i, r, -1), at(i, r, 1)];
      for (let i = 0; i < n; i++) {
        m.hull([0, 1, 2, 3].flatMap((r) => [...both(i, r), ...both(i + 1, r)]));
        for (const e of [-1, 1]) m.plate(at(i, 3, e), at(i + 1, 3, e), at(i + 1, 4, e), at(i, 4, e), 0.24);
      }
      for (let i = 0; i < n; i++) for (let r = 0; r < 4; r++) for (const e of [-1, 1]) {
        m.paint(tones[r], 0.07);
        const q = [at(i, r, e), at(i + 1, r, e), at(i + 1, r + 1, e), at(i, r + 1, e)];
        m.quad(q[0], q[1], q[2], q[3]);
        m.quad(q[3], q[2], q[1], q[0]);
      }
      // The sides meet in a stem ahead of the deck, under the bowsprit
      const stem = (r: number): [number, number, number] => [0, rows[r][0] + (r === 4 ? 3 : 0), at(n, r, 1)[2] + w * (0.1 + r * 0.05)];
      for (let r = 0; r < 4; r++) for (const e of [-1, 1]) {
        m.paint(tones[r], 0.07);
        const q = [at(n, r, e), stem(r), stem(r + 1), at(n, r + 1, e)];
        m.quad(q[0], q[1], q[2], q[3]);
        m.quad(q[3], q[2], q[1], q[0]);
      }
      m.hull([0, 1, 2, 3].flatMap((r) => [...both(n, r), stem(r)]));
      for (const e of [-1, 1]) m.plate(at(n, 3, e), stem(3), stem(4), at(n, 4, e), 0.24);
      const tip = wide(1) * w * 0.49;
      m.hull([h - 0.02, h - 0.6].flatMap((y) => [[-tip, y, d / 2], [0, y, d / 2 + w * 0.3], [tip, y, d / 2]]));
      m.paint(PLANK, 0.05).tri(-tip, h - 0.02, d / 2, 0, h - 0.02, d / 2 + w * 0.3, tip, h - 0.02, d / 2);
      for (let i = 0; i < n; i++) {
        const [a, b] = [wide(i / n) * w * 0.49, wide((i + 1) / n) * w * 0.49];
        const [z0, z1] = [(i / n - 0.5) * d, ((i + 1) / n - 0.5) * d];
        m.paint(i % 2 ? PLANK : '#a87650', 0.05).quad([-a, h - 0.02, z0], [-b, h - 0.02, z1], [b, h - 0.02, z1], [a, h - 0.02, z0]);
        if (i > 1 && i < 11 && i % 2 === 0) for (const e of [-1, 1]) m.soft().paint(INK).box((e * w * wide(i / n) * 0.985) / 2, h * 0.62, z0 + 1.2, 0.5, 1.1, 1.2).hard();
      }
      // Her stern, low enough to come aboard over
      m.paint('#5e4032', 0.08).box(0, h / 2 - 1.6, -d / 2, w * 0.9, h + 2.2, 0.6);
      for (let i = -2; i <= 2; i++) lit.paint(home.glow, 0.04).box(i * w * 0.15, h * 0.62, -d / 2 - 0.34, 1.2, 1.4, 0.1);
      const mast = (z: number, tall: number, sails: number): void => {
        m.paint('#6e4d3a', 0.05).cyl(0, h - 1, z, 0.55, 0.32, tall, 7);
        for (let i = 0; i < sails; i++) {
          const y = h + tall * (0.42 + i * 0.27);
          const wd = w * (1.25 - i * 0.32);
          const ht = tall * 0.21;
          m.hard().paint('#6e4d3a').box(0, y + ht / 2 + 0.2, z + 0.5, wd + 1, 0.3, 0.3).soft();
          for (let k = 0; k < 6; k++) {
            const c0 = (k / 6 - 0.5) * 2;
            const c1 = ((k + 1) / 6 - 0.5) * 2;
            const z0 = z + 0.6 + (1 - c0 * c0) * 1.5;
            const z1 = z + 0.6 + (1 - c1 * c1) * 1.5;
            const q = [[(c0 * wd) / 2, y - ht / 2, z0], [(c1 * wd) / 2, y - ht / 2, z1], [(c1 * wd) / 2, y + ht / 2, z + 0.6], [(c0 * wd) / 2, y + ht / 2, z + 0.6]];
            m.paint(k % 2 ? BONE : '#f0dcc0', 0.03).quad(q[0], q[1], q[2], q[3]);
            m.quad(q[3], q[2], q[1], q[0]);
          }
        }
        m.soft().paint(ORANGE).box(0, h + tall - 1.2, z - 1.3, 0.08, 1.1, 2.4).hard();
      };
      mast(d / 2 - 11.5, 30, 2);
      m.paint('#6e4d3a').beam(0, h + 1.6, d / 2 - 1, 0, h + 6.5, d / 2 + 10, 0.42);
      for (const e of [-1, 1]) m.paint('#e8d6b0').beam(e * w * 0.42, h + 1, d / 2 - 16, 0, h + 26, d / 2 - 11.5, 0.1);
      break;
    }
    case 'skyisle': {
      // A piece of the island that never came down
      const n = 14;
      const ring = (t: number, k: number, y: number): [number, number, number] => {
        const a = (t / n) * PI * 2;
        const [x, z] = [dsin(a), dcos(a)];
        // Squarish, so there is ground wherever it looks like it
        const q = 1 / dpow(dpow(Math.abs(x), 5) + dpow(Math.abs(z), 5), 0.2);
        const j = 1 + (noise2(t * 1.7, k * 9, 3) - 0.5) * (k > 0.99 ? 0.05 : 0.34);
        return [x * q * k * j * (w / 2 + 1), y, z * q * k * j * (d / 2 + 1)];
      };
      const levels: [number, number][] = [[1, 0], [1.02, -1.3], [0.86, -h * 0.28], [0.56, -h * 0.55], [0.24, -h * 0.82], [0.05, -h * 1.08]];
      for (let r = 0; r < 5; r++) m.hull([r, r + 1].flatMap((k) => Array.from({ length: n }, (_, i) => ring(i, ...levels[k]))));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        m.paint(i % 2 ? look.grass[1] : look.grass[2], 0.04).tri(0, 0.02, 0, ...ring(i, 1, 0.02), ...ring(j, 1, 0.02));
        for (let r = 0; r < 5; r++) {
          m.paint(r === 0 ? look.grass[0] : look.rock[(i + r) % 3], 0.09);
          m.quad(ring(i, levels[r + 1][0], levels[r + 1][1]), ring(j, levels[r + 1][0], levels[r + 1][1]), ring(j, levels[r][0], levels[r][1]), ring(i, levels[r][0], levels[r][1]));
        }
      }
      // A few trees that went up with it, well out of the way
      for (const [tx, tz] of [[-0.8, -0.1], [0.82, 0.2], [-0.78, 0.55], [0.76, 0.7], [0.1, 0.9]]) {
        const [x, z, q] = [(tx * w) / 2, (tz * d) / 2, 0.8 + rnd(tx * 9) * 0.5];
        m.paint(look.trunk, 0.06).cyl(x, 0, z, 0.3 * q, 0.2 * q, 2.4 * q, 5);
        m.soft().paint(look.leaves[Math.floor(rnd(tz * 7) * 3)], 0.08).rock(x, 3.6 * q, z, 1.7 * q, 1.9 * q, 1.7 * q, tx * 9, Math.round(tz * 10) + 20, 0.2).hard();
      }
      // Roots, and crumbs that float along with it
      for (let i = 0; i < 9; i++) {
        const a = rnd(i) * 6.28;
        const k = 1.25 + rnd(i + 20) * 0.7;
        const [x, z] = [dsin(a) * k * w * 0.62, dcos(a) * k * d * 0.5];
        if (z < 0 && Math.abs(x) < w * 0.75) continue;
        const r = 0.7 + rnd(i + 40) * 1.6;
        m.paint(look.rock[i % 3], 0.1).rock(x, -2 - rnd(i + 60) * 9, z, r, r * 0.9, r, a, i);
        m.soft().paint(look.grass[1], 0.05).rock(x, -2 - rnd(i + 60) * 9 + r * 0.6, z, r * 0.85, r * 0.35, r * 0.85, a, i).hard();
      }
      for (let i = 0; i < 10; i++) {
        const a = rnd(i + 80) * 6.28;
        m.paint('#5e4032', 0.1).beam(dsin(a) * w * 0.3, -h * 0.35, dcos(a) * d * 0.3, dsin(a) * w * 0.27, -h * 0.35 - 4 - rnd(i) * 5, dcos(a) * d * 0.27, 0.25);
      }
      break;
    }
    case 'airship': {
      // Two balloons side by side, with a deck slung between them
      const [a, b] = pick([[ORANGE, BONE], [TEAL, '#ffb534'], ['#e5383f', BONE], ['#3a6fe0', '#ffd257'], ['#8f5fb5', '#ffd9e6']], 8);
      const R = 10.5;
      const rings: [number, number][] = [[0.14, 0], [0.55, 0.2], [0.88, 0.45], [1, 0.72], [0.9, 1.02], [0.58, 1.3], [0, 1.42]];
      const n = 14;
      for (const e of [-1, 1]) for (const f of d > 30 ? [-0.32, 0.32] : [0]) {
        const [cx, cz] = [e * (w / 2 + 8.5), f * d];
        const low = 9 + (e + f) * 1.6;
        const at = (t: number, [q, y]: [number, number]): [number, number, number] => [cx + dsin(t) * q * R, low + y * R * 1.25, cz + dcos(t) * q * R];
        for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
          const [t0, t1] = [(k / n) * PI * 2, ((k + 1) / n) * PI * 2];
          m.paint(i === 3 ? b : k % 2 ? a : b, 0.03).quad(at(t0, rings[i]), at(t1, rings[i]), at(t1, rings[i + 1]), at(t0, rings[i + 1]));
        }
        m.hull(rings.flatMap((q) => Array.from({ length: q[0] ? n : 1 }, (_, k) => at((k / n) * PI * 2, q))));
        m.paint('#a4734c', 0.07).box(cx, low - 3.4, cz, 2.2, 1.4, 2.2).paint('#6b4634').box(cx, low - 2.65, cz, 2.4, 0.18, 2.4);
        for (const x of [-1, 1]) for (const z of [-1, 1]) m.beam(cx + x, low - 2.7, cz + z, cx + x * 1.2, low + 0.4, cz + z * 1.2, 0.08);
        lit.paint('#ffb23a', 0.05).cyl(cx, low - 1.6, cz, 0.4, 0, 1.9, 6);
        m.paint('#e8d6b0');
        for (const z of [-4, 4]) m.beam((e * w) / 2, 0, cz + z, cx, low - 3.4, cz, 0.12).beam((e * w) / 2, 0, cz + z, cx - e * R * 0.8, low + R * 0.75, cz, 0.09);
      }
      m.paint('#6b4634', 0.05);
      for (const e of [-1, 1]) m.box((e * w) / 2, -0.7, 0, 0.6, 0.9, d);
      for (let i = 0; i < 5; i++) m.box(0, -0.8, (i / 4 - 0.5) * d * 0.96, w + 1.2, 0.5, 0.6);
      break;
    }
    case 'rig': {
      const [hx, hz] = [w / 2, d / 2];
      m.paint('#6a6f7a', 0.05).box(0, -0.32, 0, w, 0.6, d).paint('#e0a52e', 0.04);
      for (const e of [-1, 1]) m.box(e * hx, -0.9, 0, 0.7, 1.5, d);
      m.box(0, -0.9, hz, w, 1.5, 0.7).box(0, -0.9, -hz, w, 1.5, 0.7);
      const foot = -p.y - 6;
      for (const e of [-1, 1]) for (const f of [-1, 1]) {
        m.paint('#c9502f', 0.05).cyl(e * (hx - 1.5), foot, f * (hz - 1.5), 1.2, 1, -foot - 0.6, 9);
        for (let i = 0; i < 2; i++) m.paint('#8a8f99', 0.05).beam(e * (hx - 1.5), foot * (0.2 + i * 0.35), f * (hz - 1.5), e * (hx - 1.5), foot * (0.5 + i * 0.35), -f * (hz - 1.5), 0.4).beam(e * (hx - 1.5), foot * (0.2 + i * 0.35), f * (hz - 1.5), -e * (hx - 1.5), foot * (0.5 + i * 0.35), f * (hz - 1.5), 0.4);
      }
      // Cabins, with the derrick on top of them
      const [bx, bz] = [hx - 3, hz - 9];
      m.paint('#e9ecef', 0.04).box(bx, 3, bz, 5.2, 6, 12).paint('#c9502f').box(bx, 6.2, bz, 5.6, 0.4, 12.4);
      for (let i = -2; i <= 2; i++) lit.paint('#ffd27a', 0.05).box(bx - 2.65, 4, bz + i * 2.2, 0.1, 0.9, 1.2);
      m.paint('#e0a52e', 0.05);
      for (const e of [-1, 1]) for (const f of [-1, 1]) m.beam(bx + e * 2.2, 6.4, bz + f * 2.6, bx + e * 0.5, 6.4 + h, bz + f * 0.5, 0.35);
      m.soft();
      for (let i = 0; i < 6; i++) {
        const [y, y1] = [6.4 + (i * h) / 6, 6.4 + ((i + 1) * h) / 6];
        const [k, k1] = [2.3 - i * 0.3, 2 - i * 0.3];
        for (const e of [-1, 1]) m.beam(bx + e * k, y, bz - k, bx + e * k1, y1, bz + k1, 0.16).beam(bx - k, y, bz + e * k, bx + k1, y1, bz + e * k1, 0.16);
      }
      lit.paint('#ff5a2a').box(bx, 7 + h, bz, 0.7, 0.7, 0.7);
      // A crane over the side
      m.hard().paint('#c9502f', 0.05).cyl(-hx + 1.4, 0, hz - 3, 0.9, 0.8, 7, 8).beam(-hx + 1.4, 7, hz - 3, -hx - 9, 14, hz + 4, 0.7);
      m.paint(INK).beam(-hx - 9, 14, hz + 4, -hx - 9, 4, hz + 4, 0.08);
      // Somewhere to land
      m.soft().paint(BONE, 0.02);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * 6.283;
        m.box(dsin(a) * 6, 0.03, -hz + 12 + dcos(a) * 6, 1.5, 0.05, 0.4, a);
      }
      for (const e of [-1, 1]) m.box(e * 1.6, 0.03, -hz + 12, 0.7, 0.05, 5);
      m.box(0, 0.03, -hz + 12, 3, 0.05, 0.7);
      break;
    }
    case 'catwalk': {
      // Legs and two ropes: nothing to stop you riding off the side
      m.paint(WOOD, 0.08);
      const slope = h;
      for (const a of [-1, 1]) {
        const x = (a * w) / 2;
        m.beam(x, -0.45 - (slope * d) / 2, -d / 2, x, -0.45 + (slope * d) / 2, d / 2, 0.2);
        if (p.seed % 2 === 0) {
          m.box(x, 0.35, 0, 0.13, 1.5, 0.13);
          m.beam(x * 0.9, -0.5, 0, x * 1.5, Math.max(-24, -p.y - 5.5), 0, 0.28);
        }
        m.paint('#e8d6b0').beam(x, (p.seed % 2 ? 0.7 : 1) - (slope * d) / 2, -d / 2, x, (p.seed % 2 ? 1 : 0.7) + (slope * d) / 2, d / 2, 0.06).paint(WOOD, 0.08);
      }
      break;
    }
    case 'totem': {
      const tones = [ORANGE, TEAL, '#ffb534', BONE, '#c9402c'];
      const n = Math.max(2, Math.round(h / 2));
      for (let i = 0; i < n; i++) {
        const y = (i * h) / n;
        const tall = h / n;
        m.paint(i % 2 ? '#8a5a3c' : '#9d6a48', 0.07).cyl(0, y - (i ? 0 : 1), 0, w * 0.46, w * 0.5, tall + (i ? 0 : 1) - 0.06, 8);
        // A face on each, none of them pleased to see you
        m.soft().paint(BONE);
        for (const a of [-1, 1]) m.box(a * w * 0.2, y + tall * 0.62, w * 0.45, w * 0.2, tall * 0.2, 0.18);
        m.paint(INK);
        for (const a of [-1, 1]) m.box(a * w * 0.2, y + tall * 0.6, w * 0.5, w * 0.09, tall * 0.11, 0.18).box(a * w * 0.2, y + tall * 0.8, w * 0.47, w * 0.3, tall * 0.08, 0.2, 0, 0, a * 0.3);
        m.paint(tones[(i + Math.floor(p.seed * 5)) % 5]).box(0, y + tall * 0.42, w * 0.53, w * 0.16, tall * 0.26, 0.3).box(0, y + tall * 0.18, w * 0.47, w * 0.5, tall * 0.13, 0.18).hard();
      }
      m.paint(tones[Math.floor(p.seed * 5)], 0.05);
      for (const a of [-1, 1]) m.box(a * w * 0.95, h - 0.6, 0, w * 1.1, 0.7, 0.2, 0, 0, a * 0.3).box(a * w * 1.35, h - 0.85, 0, w * 0.7, 0.4, 0.18, 0, 0, a * 0.3);
      break;
    }
    case 'bigtree': {
      const r = w * 0.48;
      m.paint(look.trunk, 0.08).cyl(0, -2, 0, r * 1.45, r, 4.5, 9, false).cyl(0, 2.5, 0, r, r * 0.72, h * 0.4, 9, false);
      around(6, (a, b, _t, i) => m.beam(a * r * 0.7, 1.6, b * r * 0.7, a * r * 2.5, under(a * r * 2.5, b * r * 2.5) - 0.4, b * r * 2.5, 0.9 + (i % 2) * 0.3), p.seed * 5);
      const y = h * 0.42 + 2;
      around(6, (a, b, _t, i) => {
        const [x, z] = [a * h * 0.3, b * h * 0.3];
        m.paint(look.trunk, 0.08).beam(0, y - 2.5, 0, x, y + 2 + (i % 2) * 2.4, z, 1);
        m.soft().paint(look.leaves[i % 3], 0.09).rock(x * 1.15, y + 3.4 + (i % 2) * 2.6, z * 1.15, h * 0.21, h * 0.13, h * 0.21, i, i + p.seed * 40, 0.1);
        if (i % 2) lit.paint(home.glow, 0.04).box(x * 1.1, y - 0.8, z * 1.1, 0.5, 0.7, 0.5);
        m.paint(INK).beam(x * 1.1, y - 0.4, z * 1.1, x * 1.1, y + 2.4, z * 1.1, 0.06).hard();
      }, p.seed * 5 + 0.4);
      m.soft().paint(look.leaves[0], 0.09).rock(0, h * 0.8, 0, h * 0.3, h * 0.2, h * 0.3, 1, p.seed * 70, 0.1);
      m.paint(look.leaves[1], 0.09).rock(h * 0.08, h * 0.96, 0, h * 0.18, h * 0.12, h * 0.18, 2, p.seed * 90, 0.1);
      break;
    }
    case 'pyramid': {
      for (let i = 0; i < 5; i++) {
        const k = w * (1 - i * 0.19);
        const y0 = i === 0 ? -1.5 : (i * h) / 5;
        m.paint(i % 2 ? home.wall[1] : home.stone, 0.05).box(0, (y0 + ((i + 1) * h) / 5) / 2, 0, k, ((i + 1) * h) / 5 - y0, k);
        m.soft().paint(home.trim, 0.05).box(0, ((i + 1) * h) / 5 - 0.18, 0, k + 0.25, 0.36, k + 0.25).hard();
      }
      // A stair up one side, and a light somebody keeps burning
      m.paint(home.wall[0], 0.05);
      for (let i = 0; i < 15; i++) m.box(0, ((i + 0.5) * h) / 15 - 0.5, w / 2 + 0.7 - (i / 15) * w * 0.4, 3.4, h / 15 + 1, 1.7);
      m.paint(home.stone, 0.06).box(0, h + 1.5, 0, w * 0.14, 3, w * 0.14).paint(home.roof[0]).box(0, h + 3.2, 0, w * 0.18, 0.5, w * 0.18);
      lit.paint(home.glow, 0.05).box(0, h + 1.3, w * 0.07 + 0.05, 1.1, 2, 0.1).box(0, h * 0.2, w / 2 + 1.6, 0.01, 0.01, 0.01);
      break;
    }
    case 'obelisk':
      m.paint(home.stone, 0.06).box(0, -0.4, 0, w * 1.7, 1.6, w * 1.7).box(0, 0.6, 0, w * 1.3, 0.5, w * 1.3);
      m.paint(home.wall[1], 0.05).cyl(0, 0.8, 0, w * 0.68, w * 0.45, h - 2, 4, false, PI / 4);
      m.paint('#ffb534', 0.05).cyl(0, h - 1.2, 0, w * 0.45, 0, 1.4, 4, true, PI / 4);
      m.soft().paint(home.trim);
      for (let i = 0; i < 4; i++) m.box(0, 2 + i * (h - 4) * 0.25, w * (0.47 - i * 0.03), w * 0.4, 0.28, 0.1);
      break;
    case 'igloo': {
      const r = w / 2;
      for (let i = 0; i < 4; i++) {
        const [a0, a1] = [(i / 4) * 1.45, ((i + 1) / 4) * 1.45];
        m.paint(i % 2 ? '#e6eff5' : '#f6fafc', 0.03).cyl(0, dsin(a0) * h - (i ? 0 : 0.4), 0, dcos(a0) * r, dcos(a1) * r, (dsin(a1) - dsin(a0)) * h + (i ? 0 : 0.4), 10, i === 3, i * 0.3);
      }
      m.paint('#dfeaf2', 0.04).box(0, 0.7, r + 0.4, 2, 1.9, 1.6);
      lit.paint(home.glow, 0.05).box(0, 0.55, r + 1.23, 1.05, 1.3, 0.06);
      break;
    }
    case 'snowman':
      m.paint('#f8fbfd', 0.02).rock(0, h * 0.2, 0, w * 0.5, h * 0.24, w * 0.5, 0, 1, 0).rock(0, h * 0.54, 0, w * 0.37, h * 0.18, w * 0.37, 0, 2, 0).rock(0, h * 0.82, 0, w * 0.26, h * 0.13, w * 0.26, 0, 3, 0);
      m.soft().paint(INK).box(-0.13, h * 0.86, w * 0.24, 0.09, 0.09, 0.09).box(0.13, h * 0.86, w * 0.24, 0.09, 0.09, 0.09).cyl(0, h * 0.92, 0, w * 0.3, w * 0.3, 0.06, 8).cyl(0, h * 0.93, 0, w * 0.2, w * 0.19, h * 0.15, 8);
      m.paint(ORANGE).box(0, h * 0.81, w * 0.34, 0.1, 0.1, 0.4).cyl(0, h * 0.68, 0, w * 0.3, w * 0.28, 0.16, 8);
      m.paint(WOOD);
      for (const a of [-1, 1]) m.beam(a * w * 0.3, h * 0.55, 0, a * w * 0.85, h * 0.72, 0.1, 0.07);
      break;
    case 'mast': {
      // Red and white lattice with a light on top
      const n = 9;
      for (let i = 0; i < n; i++) {
        const [y0, y1] = [(i * h) / n, ((i + 1) * h) / n];
        const [k0, k1] = [(w / 2) * (1 - (i / n) * 0.86), (w / 2) * (1 - ((i + 1) / n) * 0.86)];
        m.paint(i % 2 ? BONE : '#e2503c', 0.03);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          m.beam(a * k0, y0 - (i ? 0 : 1.5), b * k0, a * k1, y1, b * k1, 0.26);
          const [e, f] = [-b, a];
          m.beam(a * k0, y0, b * k0, e * k1, y1, f * k1, 0.12).beam(a * k1, y1, b * k1, e * k1, y1, f * k1, 0.12);
        }
      }
      m.paint(INK).cyl(0, h, 0, 0.12, 0.05, 4, 5);
      lit.paint('#ff4a3c', 0.02).rock(0, h + 0.4, 0, 0.5, 0.5, 0.5, 0, 1, 0).rock(0, h + 4, 0, 0.3, 0.3, 0.3, 0, 2, 0);
      m.soft().paint(BONE).cyl(0, h * 0.62, 0, 0.2, 1.1, 0.5, 8);
      break;
    }
    case 'animal': {
      const kind = Math.round(d);
      if (kind === 1) {
        // Penguin
        m.paint(INK, 0.03).cyl(0, 0.05, 0, 0.3, 0.36, 0.5, 8).cyl(0, 0.55, 0, 0.36, 0.18, 0.45, 8).rock(0, 1.1, 0, 0.21, 0.2, 0.22, 0, 1, 0);
        m.soft().paint(BONE).box(0, 0.52, 0.27, 0.36, 0.72, 0.16);
        m.paint('#ffb534').box(0, 1.08, 0.28, 0.1, 0.07, 0.22).box(-0.14, 0.03, 0.16, 0.18, 0.06, 0.3).box(0.14, 0.03, 0.16, 0.18, 0.06, 0.3);
        m.paint(INK);
        for (const a of [-1, 1]) m.box(a * 0.38, 0.55, 0, 0.07, 0.55, 0.24, 0, 0, a * 0.25);
      } else if (kind === 2) {
        // Camel
        m.paint('#c98f56', 0.05).rock(0, 1.35, 0, 0.42, 0.42, 0.85, 0, 1, 0.3).rock(0, 1.85, 0.1, 0.26, 0.34, 0.34, 0, 2, 0.1);
        m.beam(0, 1.4, 0.7, 0, 2.15, 1.2, 0.26).box(0, 2.25, 1.38, 0.24, 0.26, 0.52);
        for (const a of [-1, 1]) for (const f of [-1, 1]) m.box(a * 0.24, 0.5, f * 0.55, 0.15, 1.15, 0.15);
        m.paint(ORANGE).box(0, 1.72, -0.2, 0.9, 0.08, 0.6);
      } else {
        // Sheep, one in seven black
        const dark = p.seed < 0.14;
        m.paint(dark ? '#4a4048' : '#f7f0e2', 0.04).rock(0, 0.72, 0, 0.42, 0.38, 0.62, 0, p.seed * 9, 0.15);
        m.paint(dark ? '#2c2433' : '#4a3f48').box(0, 0.88, 0.68, 0.24, 0.28, 0.34).box(0, 1, 0.62, 0.5, 0.08, 0.1);
        for (const a of [-1, 1]) for (const f of [-1, 1]) m.box(a * 0.2, 0.2, f * 0.32, 0.1, 0.5, 0.1);
      }
      break;
    }
    case 'stand': {
      // Rows of people who came to watch
      for (let r = 0; r < 4; r++) {
        m.hard();
        const [y, z] = [((r + 1) * h) / 5, d / 2 - ((r + 0.5) * d) / 4];
        m.paint(PLANK, 0.06).box(0, y - 0.1, z, w, 0.2, d / 4).paint(WOOD, 0.06).box(0, y / 2 - 0.9, z - d / 8 + 0.1, w, y + 1.6, 0.14);
        m.block(0, y + 0.6, z, w * 0.96, 1.2, 0.4).soft();
        for (let i = 0; i < 11; i++) {
          if (rnd(r * 13 + i) < 0.22) continue;
          const x = -w / 2 + ((i + 0.5) * w) / 11 + (rnd(i + r * 7) - 0.5) * 0.3;
          const up = rnd(i * 3 + r) > 0.6;
          m.paint([ORANGE, TEAL, '#ffb534', '#3a6fe0', '#e5383f', BONE, '#8f5fb5'][Math.floor(rnd(i * 5 + r * 3) * 7)], 0.05).box(x, y + 0.45, z, 0.5, 0.75, 0.36);
          if (up) for (const a of [-1, 1]) m.box(x + a * 0.33, y + 1.05, z, 0.13, 0.65, 0.13, 0, 0, -a * 0.3);
          m.paint(['#f0c39a', '#c98f62', '#8a5a3c', '#e8b088'][Math.floor(rnd(i + r * 11) * 4)], 0.03).box(x, y + 1.02, z, 0.31, 0.34, 0.31);
        }
      }
      m.hard().paint(INK);
      for (const a of [-1, 1]) m.box((a * w) / 2, h * 0.9, -d / 2, 0.18, h * 1.9, 0.18).box((a * w) / 2, h * 0.75, d / 2, 0.18, h * 2.2, 0.18);
      m.block(0, h * 1.85, 0, w, 0.12, d + 1).soft();
      for (let i = 0; i < 8; i++) m.paint(i % 2 ? BONE : ORANGE, 0.03).box(-w / 2 + ((i + 0.5) * w) / 8, h * 1.85, 0, w / 8, 0.12, d + 1, 0, 0.0);
      break;
    }
    case 'flag': {
      m.paint(BONE).cyl(0, -0.6, 0, 0.09, 0.06, h + 0.6, 6);
      m.soft().paint(pick([ORANGE, '#ffb534', TEAL], 7), 0.04);
      const y = h - 0.7;
      for (const f of [1, -1]) f > 0 ? m.tri(0, y - 0.65, 0.02, 1.9, y, 0.25, 0, y + 0.65, 0.02) : m.tri(0, y + 0.65, 0, 1.9, y, 0.23, 0, y - 0.65, 0);
      break;
    }
    case 'balloon': {
      const [a, b] = pick([[ORANGE, BONE], [TEAL, '#ffb534'], ['#e5383f', BONE], ['#3a6fe0', '#ffd257'], ['#8f5fb5', '#ffd9e6']], 8);
      const r = w / 2;
      const rings: [number, number][] = [[0.16, 0], [0.62, 0.24], [0.95, 0.52], [1, 0.72], [0.84, 0.94], [0.45, 1.1], [0, 1.16]];
      const n = 12;
      for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
        const [t0, t1] = [(k / n) * PI * 2, ((k + 1) / n) * PI * 2];
        const at = (t: number, [q, y]: [number, number]): [number, number, number] => [dsin(t) * q * r, 3 + y * w, dcos(t) * q * r];
        m.paint(i === 2 ? b : k % 2 ? a : b, 0.03).quad(at(t0, rings[i]), at(t1, rings[i]), at(t1, rings[i + 1]), at(t0, rings[i + 1]));
      }
      m.hull(rings.flatMap(([q, y]) => Array.from({ length: q ? n : 1 }, (_, k): P3 => [dsin((k / n) * PI * 2) * q * r, 3 + y * w, dcos((k / n) * PI * 2) * q * r])));
      m.paint('#a4734c', 0.07).box(0, 0, 0, 1.7, 1.2, 1.7).paint('#6b4634').box(0, 0.65, 0, 1.9, 0.16, 1.9);
      for (const x of [-1, 1]) for (const z of [-1, 1]) m.beam(x * 0.8, 0.6, z * 0.8, x * r * 0.13, 3.1, z * r * 0.13, 0.07);
      lit.paint('#ffb23a', 0.05).cyl(0, 1.7, 0, 0.28, 0, 1.3, 5);
      break;
    }
    default:
      break;
  }
}
