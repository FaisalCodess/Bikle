import type { Prop } from '../kit';
import type { Look } from '../looks';
import { CELL, CELLS, HALF, MOUTH, type MapData } from '../map';
import { dcos, dpow, dsin } from '../../sim/dmath';
import { noise2 } from '../../sim/rng';
import { drawSet } from './sets';
import type { P3, Shapes } from './shapes';

const BONE = '#fff3dc';
const INK = '#2c2433';
const ORANGE = '#ff6a2b';
const WOOD = '#9a6a48';
const PLANK = '#b98355';

const PI = 3.141592653589793;

/** Builds one thing. `m` takes ordinary surfaces, `lit` takes the ones that glow. */
export function drawProp(p: Prop, look: Look, map: MapData, m: Shapes, lit: Shapes, ground: (x: number, z: number) => number): void {
  const { w, h, d } = p;
  const home = look.homes;
  const pick = <T>(list: readonly T[], salt = 0): T => list[Math.floor((((p.seed * 9301 + salt * 0.37) % 1) + 1) % 1 * list.length)];
  const rnd = (salt: number): number => (((p.seed * 7919.7 + salt * 0.6180339) % 1) + 1) % 1;
  const cold = look.homes.roof[0] === '#f2f6f8';
  m.hard().frame(p.x, p.y, p.z, p.yaw);
  lit.frame(p.x, p.y, p.z, p.yaw);
  /** A glowing window in the wall facing `side`: 0 front (+z), 1 back, 2 left, 3 right. */
  const window = (side: number, a: number, y: number, s: number): void => {
    const f = side < 2 ? d / 2 : w / 2;
    const k = side % 2 ? -1 : 1;
    const at = (off: number, out: number): [number, number] => (side < 2 ? [a + off, k * (f + out)] : [k * (f + out), a + off]);
    const [x, z] = at(0, 0.02);
    const flat: [number, number, number] = side < 2 ? [s, s * 1.15, 0.08] : [0.08, s * 1.15, s];
    lit.paint(home.glow, 0.06).box(x, y, z, ...flat);
    m.paint(home.trim);
    const [bx, bz] = at(0, 0.07);
    m.box(bx, y, bz, side < 2 ? 0.09 : 0.06, s * 1.15, side < 2 ? 0.06 : 0.09);
    m.box(bx, y - s * 0.66, bz, side < 2 ? s * 1.35 : 0.2, 0.12, side < 2 ? 0.2 : s * 1.35);
    m.box(bx, y + s * 0.64, bz, side < 2 ? s * 1.25 : 0.12, 0.1, side < 2 ? 0.12 : s * 1.25);
  };
  const doorway = (x: number): void => {
    m.paint(home.trim).box(x, 1.05, d / 2 + 0.05, 1.35, 2.25, 0.12);
    m.paint(pick(['#4b6a7a', '#7a3f34', '#5a6b3f', '#4a3a52'], 5)).box(x, 0.98, d / 2 + 0.1, 1.05, 2, 0.1);
    m.paint(home.stone).box(x, 0.02, d / 2 + 0.55, 1.7, 0.24, 0.9);
  };

  switch (p.kind) {
    case 'house': {
      const wall = pick(home.wall);
      m.paint(home.stone, 0.08).box(0, -1.1, 0, w + 0.3, 3, d + 0.3);
      m.paint(wall, 0.03).box(0, h / 2, 0, w, h, d);
      if (home.shape === 'flat') {
        m.paint(pick(home.roof)).box(0, h + 0.1, 0, w + 0.35, 0.3, d + 0.35);
        for (const s of [-1, 1]) {
          m.box(0, h + 0.45, (s * d) / 2, w + 0.35, 0.5, 0.35);
          m.box((s * w) / 2, h + 0.45, 0, 0.35, 0.5, d + 0.35);
        }
        m.paint(home.trim).soft();
        for (let i = 0; i < 5; i++) m.box(-w / 2 + ((i + 0.5) * w) / 5, h - 0.35, d / 2 + 0.25, 0.2, 0.2, 0.7);
        m.hard();
        if (p.seed > 0.45) {
          m.paint(pick(home.wall, 3), 0.03).box(w * 0.18, h + 1.4, -d * 0.12, w * 0.5, 2.6, d * 0.55);
          m.paint(pick(home.roof)).box(w * 0.18, h + 2.75, -d * 0.12, w * 0.55, 0.25, d * 0.62);
        }
        m.paint(pick([ORANGE, '#1d9a93', '#e8b24a'], 7)).box(0, 2.75, d / 2 + 0.8, w * 0.55, 0.08, 1.5, 0, 0.3);
      } else {
        const rise = d * (home.shape === 'cone' ? 0.62 : home.shape === 'pagoda' ? 0.42 : 0.52);
        m.gableEnd(h, w, d, rise);
        const tile = pick(home.roof, 2);
        m.paint(tile, 0.08).gable(h, w, d, rise, home.shape === 'pagoda' ? 0.95 : 0.5, cold ? 0.4 : 0.22);
        if (home.shape === 'pagoda') {
          // Turned-up eaves and a ridge beam
          m.paint(home.trim).box(0, h + rise + 0.2, 0, w + 2.2, 0.28, 0.3);
          for (const s of [-1, 1]) for (const f of [-1, 1]) m.paint(tile).box(s * (w / 2 + 0.95), h - 0.12, f * (d / 2 + 0.85), 0.7, 0.2, 0.7, 0, 0, s * 0.45);
          m.soft().paint(home.trim).box(0, h * 0.62, 0, w + 0.12, 0.16, d + 0.12);
        } else {
          m.soft().paint(home.trim);
          for (const s of [-1, 1]) for (const f of [-1, 1]) m.box((s * w) / 2, h / 2, (f * d) / 2, 0.24, h, 0.24);
          m.box(0, h - 0.1, 0, w + 0.14, 0.2, d + 0.14);
          if (h > 4.6) m.box(0, h * 0.52, 0, w + 0.14, 0.2, d + 0.14);
          for (const s of [-1, 1]) m.beam((s * w) / 2, 0.2, d / 2 + 0.05, (s * w) / 2 - s * w * 0.22, h * 0.5, d / 2 + 0.05, 0.16);
        }
        // Chimney
        m.hard().paint(home.stone, 0.09).box(w * 0.28, h + rise * 0.85, -d * 0.18, 0.75, rise * 1.1 + 0.6, 0.75);
        m.paint(home.trim).box(w * 0.28, h + rise * 1.4 + 0.35, -d * 0.18, 0.95, 0.2, 0.95);
      }
      m.soft();
      const door = (rnd(1) - 0.5) * w * 0.3;
      doorway(door);
      for (const s of [-1, 1]) {
        const a = door + s * w * 0.32;
        if (Math.abs(a) < w / 2 - 0.6) window(0, a, 1.75, 0.95);
        if (h > 4.6) window(0, s * w * 0.24, h * 0.76, 0.85);
        window(2 + (s > 0 ? 0 : 1), 0, 1.8, 0.95);
        window(1, s * w * 0.24, 1.8, 0.9);
      }
      // Something growing by the door
      m.paint(look.leaves[1], 0.12).rock(door + 1.35, 0.3, d / 2 + 0.75, 0.5, 0.55, 0.45, p.seed * 6, p.seed * 50, 0.1);
      break;
    }
    case 'hut': {
      const r = w / 2;
      m.paint(home.stone, 0.08).cyl(0, -2.2, 0, r + 0.2, r + 0.15, 2.4, 9);
      m.paint(pick(home.wall), 0.05).cyl(0, 0.1, 0, r, r * 0.95, h, 9, false);
      m.paint(pick(home.roof, 1), 0.1).cyl(0, h - 0.35, 0, r + 0.75, 0, r * 1.25, 9);
      m.paint(pick(home.roof), 0.1).cyl(0, h - 0.1 + r * 0.55, 0, r * 0.62, 0, r * 0.95, 9);
      m.paint(home.trim).cyl(0, h + r * 1.15, 0, 0.09, 0.06, 0.9, 5);
      m.soft().paint(home.trim).box(0, 1, r * 0.97, 1.3, 2.1, 0.25);
      lit.paint(home.glow, 0.05).box(0, 0.95, r * 0.97 + 0.12, 0.95, 1.8, 0.1);
      for (const s of [-1, 1]) lit.box(s * r * 0.75, 1.7, r * 0.6, 0.55, 0.6, 0.1, s * 0.9);
      break;
    }
    case 'tower': {
      const r = w / 2;
      const top = h - 3;
      m.paint(home.stone, 0.09);
      for (let i = 0; i < 4; i++) m.cyl(0, -2 + (i * (top + 2)) / 4, 0, r * (1.12 - i * 0.06), r * (1.07 - i * 0.06), (top + 2) / 4, 8, false, i * 0.15);
      m.paint(home.trim).cyl(0, top - 0.5, 0, r * 0.95, r * 1.25, 0.6, 8);
      m.paint(home.stone, 0.09).cyl(0, top + 0.1, 0, r * 1.22, r * 1.22, 0.9, 8);
      if (p.seed > 0.5) {
        for (let i = 0; i < 8; i++) m.box(dsin((i + 0.5) * 0.7854) * r * 1.12, top + 1.4, dcos((i + 0.5) * 0.7854) * r * 1.12, r * 0.5, 0.9, 0.4, (i + 0.5) * 0.7854);
        m.paint(home.trim).cyl(0, top + 0.8, 0, 0.1, 0.07, 5.2, 5);
        m.soft().paint(ORANGE).box(1.1, top + 5.3, 0, 2.1, 1.2, 0.08);
      } else {
        for (let i = 0; i < 6; i++) m.box(dsin(i * 1.0472) * r * 0.95, top + 1.9, dcos(i * 1.0472) * r * 0.95, 0.24, 2, 0.24);
        lit.paint(home.glow, 0.05).cyl(0, top + 0.9, 0, 0.6, 0.45, 1.2, 6);
        m.paint(pick(home.roof), 0.08).cyl(0, top + 2.8, 0, r * 1.45, 0, r * 1.7, 8);
      }
      for (let i = 0; i < 3; i++) lit.paint(home.glow, 0.05).box(dsin(i * 2.1) * r * 1.0, top * (0.3 + i * 0.22), dcos(i * 2.1) * r * 1.0, 0.5, 1.2, 0.22, i * 2.1);
      m.soft().paint(home.trim).box(0, 1.1, r * 1.05, 1.5, 2.5, 0.4);
      break;
    }
    case 'windmill': {
      const r = w / 2;
      m.paint(home.stone, 0.08).cyl(0, -2, 0, r * 1.15, r * 1.05, 3.4, 8);
      m.paint(pick(home.wall), 0.04).cyl(0, 1.4, 0, r, r * 0.68, h - 1.4, 8, false);
      m.soft().paint(home.trim).cyl(0, h * 0.5, 0, r * 0.88, r * 0.88, 0.25, 8).hard();
      m.paint(pick(home.roof), 0.08).cyl(0, h - 0.1, 0, r * 0.85, 0, r * 1.05, 8);
      m.paint(home.trim).box(0, h - 0.6, r * 0.75, 0.5, 0.5, 2);
      m.soft().box(0, 1.1, r * 1.02, 1.4, 2.4, 0.35);
      for (let i = 0; i < 3; i++) lit.paint(home.glow, 0.05).box(dsin(i * 2.1 + 0.5) * r * 0.86, h * (0.3 + i * 0.18), dcos(i * 2.1 + 0.5) * r * 0.86, 0.6, 0.9, 0.25, i * 2.1 + 0.5);
      break;
    }
    case 'lookout': {
      m.paint(WOOD, 0.08);
      for (const a of [-1, 1]) for (const f of [-1, 1]) m.beam((a * w) / 2, -1.5, (f * d) / 2, a * w * 0.4, h, f * d * 0.4, 0.26);
      for (let i = 0; i < 3; i++) {
        const [y0, y1] = [(i * h) / 3, ((i + 1) * h) / 3];
        const k = 0.47 - i * 0.03;
        for (const s of [-1, 1]) {
          m.beam(-w * k, y0, s * d * k, w * k, y1, s * d * k, 0.13);
          m.beam(s * w * k, y0, d * k, s * w * k, y1, -d * k, 0.13);
        }
      }
      m.paint(PLANK, 0.07).box(0, h, 0, w * 1.15, 0.22, d * 1.15);
      for (const s of [-1, 1]) {
        m.block(0, h + 0.5, s * d * 0.55, w * 1.15, 1, 0.12).block(s * w * 0.55, h + 0.5, 0, 0.12, 1, d * 1.15);
        m.box(0, h + 0.95, s * d * 0.55, w * 1.15, 0.12, 0.1);
        m.box(s * w * 0.55, h + 0.95, 0, 0.1, 0.12, d * 1.15);
        for (const f of [-1, 1]) m.box(s * w * 0.54, h + 1.2, f * d * 0.54, 0.16, 2.4, 0.16);
      }
      m.paint(pick(home.roof), 0.08).cyl(0, h + 2.4, 0, w * 0.95, 0, 1.7, 4, true, PI / 4);
      m.paint(WOOD);
      for (let i = 0; i < h * 2; i++) m.box(0, i * 0.5, d * 0.5 - (i / (h * 2)) * d * 0.09 + 0.1, 0.8, 0.07, 0.08);
      lit.paint(home.glow, 0.05).box(0, h + 1.9, 0, 0.35, 0.45, 0.35);
      break;
    }
    case 'pump': {
      // Water tank on stilts
      m.paint(WOOD, 0.08);
      for (let i = 0; i < 6; i++) m.beam(dsin(i * 1.0472) * w * 0.5, -1.5, dcos(i * 1.0472) * w * 0.5, dsin(i * 1.0472) * w * 0.36, h * 0.6, dcos(i * 1.0472) * w * 0.36, 0.26);
      m.cyl(0, h * 0.6 - 0.1, 0, w * 0.5, w * 0.5, 0.25, 10);
      m.paint(pick(['#9a5a3e', '#7f5a48']), 0.1).cyl(0, h * 0.6, 0, w * 0.44, w * 0.42, h * 0.32, 10);
      m.soft().paint('#5a4a48').cyl(0, h * 0.68, 0, w * 0.455, w * 0.455, 0.14, 10).cyl(0, h * 0.84, 0, w * 0.45, w * 0.45, 0.14, 10);
      m.hard().paint(pick(home.roof), 0.08).cyl(0, h * 0.92, 0, w * 0.52, 0, h * 0.16, 10);
      break;
    }
    case 'lighthouse': {
      const r = w / 2;
      m.paint(home.stone, 0.08).cyl(0, -3, 0, r * 1.5, r * 1.3, 4, 8);
      for (let i = 0; i < 6; i++) m.paint(i % 2 ? '#e2503c' : '#fff6e8', 0.03).cyl(0, 1 + (i * (h - 5)) / 6, 0, r * (1.05 - i * 0.075), r * (0.975 - i * 0.075), (h - 5) / 6, 10, false);
      m.paint(INK).cyl(0, h - 4, 0, r * 0.95, r * 0.95, 0.3, 10);
      lit.paint('#ffe9a8', 0.03).cyl(0, h - 3.7, 0, r * 0.45, r * 0.45, 2, 8);
      m.paint(INK).block(0, h - 2.7, 0, r * 0.9, 2, r * 0.9);
      for (let i = 0; i < 6; i++) m.box(dsin(i * 1.0472) * r * 0.55, h - 2.7, dcos(i * 1.0472) * r * 0.55, 0.12, 2, 0.12);
      m.paint('#e2503c').cyl(0, h - 1.7, 0, r * 0.75, 0, 1.7, 10);
      break;
    }
    case 'ruin': {
      m.paint(home.stone, 0.1);
      const n = Math.max(2, Math.round(w / 1.1));
      for (let i = 0; i < n; i++) {
        const top = h * (0.55 + 0.45 * noise2(i * 1.7, p.seed * 40, 3));
        m.soft();
        let y = -1.4;
        for (let r = 0; y < top; y += 0.7, r++) m.box(-w / 2 + ((i + 0.5) * w) / n + (r % 2 ? 0.12 : -0.12), y + 0.35, 0, w / n - 0.05, 0.66, d);
        m.hard().block(-w / 2 + ((i + 0.5) * w) / n, (y - 1.4) / 2, 0, w / n + 0.2, y + 1.4, d);
      }
      m.soft().paint(look.leaves[0], 0.12).rock(w * 0.3, 0.2, d * 0.8, 0.6, 0.5, 0.4, 1, p.seed * 9, 0.1);
      break;
    }
    case 'column': {
      m.paint(home.stone, 0.07).box(0, 0, 0, w * 1.5, 0.5, w * 1.5);
      m.cyl(0, 0.2, 0, w * 0.5, w * 0.42, h - 0.2, 8, true);
      if (h > 4) m.box(0, h + 0.15, 0, w * 1.35, 0.4, w * 1.35);
      else m.box(1.4, 0.25, 0.8, 1.6, 0.7, 0.8, p.seed * 5, 0, 0.2);
      if (look.lava) lit.paint(home.glow, 0.05).cyl(0, h, 0, 0.3, 0, 0.9, 5);
      break;
    }
    case 'stone':
      m.paint(look.rock[Math.floor(p.seed * 3)], 0.09).rock(0, h * 0.42, 0, w * 0.55, h * 0.62, w * 0.42, 0, p.seed * 90, 0.75);
      m.soft().paint(look.leaves[0], 0.1).rock(0, 0.1, w * 0.4, w * 0.6, 0.25, 0.35, 0, p.seed * 30, 0.1);
      break;
    case 'arch': {
      // Red-topped timber gate, or a stone one where people build in stone
      const half = w / 2 + d / 2;
      if (home.shape === 'pagoda') {
        m.paint(home.trim, 0.04);
        for (const s of [-1, 1]) m.cyl(s * half, -1.5, 0, 0.75, 0.62, h + 1.8, 10);
        m.box(0, h - 1.7, 0, w + 1.5, 0.75, 0.6);
        m.box(0, h + 0.7, 0, w + 6.4, 0.9, 1);
        for (const s of [-1, 1]) m.box(s * (w / 2 + 3.6), h + 1.05, 0, 2, 0.8, 1, 0, 0, s * 0.28);
        m.paint(INK).box(0, h + 1.35, 0, w + 7.4, 0.4, 1.4);
        lit.paint(home.glow, 0.05);
        for (const s of [-1, 1]) lit.cyl(s * w * 0.26, h - 3.4, 0, 0.42, 0.42, 0.95, 8);
      } else {
        for (const s of [-1, 1]) {
          m.paint(home.stone, 0.09).block(s * half, h * 0.4, 0, d, h * 1.2, d).soft();
          for (let i = -1; i < 5; i++) m.box(s * half, (i + 0.5) * (h / 5), 0, d * (i % 2 ? 1 : 0.93), h / 5 - 0.04, d * (i % 2 ? 0.93 : 1));
          m.hard().paint(pick(home.roof), 0.08).cyl(s * half, h + 1.6, 0, d * 0.85, 0, 2.6, 4, true, PI / 4);
          lit.paint(home.glow, 0.05).box(s * half, h * 0.62, d * 0.5 + 0.03, 0.6, 1.1, 0.1).box(s * half, h * 0.62, -d * 0.5 - 0.03, 0.6, 1.1, 0.1);
        }
        m.paint(home.stone, 0.09).block(0, h + 0.8, 0, w, 1.6, d * 0.8).soft();
        for (let i = 0; i < 9; i++) m.box(-w / 2 + ((i + 0.5) * w) / 9, h + 0.8, 0, w / 9 - 0.03, 1.6 + (i === 4 ? 0.5 : 0), d * 0.8);
        m.hard();
        for (let i = 0; i < 9; i += 2) m.box(-w / 2 + ((i + 0.5) * w) / 9, h + 2, 0, w / 9, 0.8, d * 0.8);
        // Bunting
        m.soft();
        for (let i = 0; i < 13; i++) m.paint([ORANGE, '#ffb534', '#1d9a93', BONE][i % 4]).box(-w / 2 + ((i + 0.5) * w) / 13, h - 0.55 - dsin(((i + 0.5) / 13) * PI) * 0.8, d * 0.45, 0.6, 0.6, 0.05, 0, 0, 0.785);
      }
      break;
    }
    case 'rockarch': {
      const half = w / 2 + d / 2;
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * PI;
        const thick = d * (0.72 + 0.35 * Math.abs(dcos(a)) + noise2(i * 0.9, p.seed * 60, 4) * 0.3);
        const y = Math.max(0, dpow(dsin(a), 0.6)) * (h + 1);
        m.paint(look.rock[i % 3], 0.09).rock(Math.sign(dcos(a)) * dpow(Math.abs(dcos(a)), 0.62) * half, y, 0, thick, thick, d * 0.85, i, i + p.seed * 80, 0.3);
      }
      m.soft().paint(look.leaves[0], 0.12);
      for (let i = 0; i < 5; i++) m.rock((i - 2) * w * 0.17, h + 2.4, (i % 2) - 0.5, 1.1, 0.7, 1, i, i + 3, 0.1);
      break;
    }
    case 'well':
      m.paint(home.stone, 0.1).cyl(0, -1, 0, 1.15, 1.1, 2, 9);
      m.soft().paint(look.water).cyl(0, 0.9, 0, 0.85, 0.85, 0.12, 9).hard();
      m.paint(WOOD);
      for (const s of [-1, 1]) m.box(s * 0.95, 1.6, 0, 0.16, 2.2, 0.16);
      m.box(0, 2.2, 0, 1.8, 0.14, 0.14);
      m.paint(pick(home.roof), 0.08).gable(2.6, 2.1, 1.8, 0.8, 0.2, 0.14);
      break;
    case 'stall': {
      m.paint(WOOD);
      for (const a of [-1, 1]) for (const f of [-1, 1]) m.box(a * w * 0.46, h / 2, f * d * 0.44, 0.13, h, 0.13).block(a * w * 0.46, h / 2, f * d * 0.44, 0.13, h, 0.13);
      m.paint(PLANK, 0.07).box(0, 0.75, d * 0.2, w * 0.95, 0.9, d * 0.5).block(0, h + 0.15, 0.2, w, 0.1, d * 1.35, 0, 0.22).soft();
      for (let i = 0; i < 7; i++) m.paint(i % 2 ? BONE : pick([ORANGE, '#1d9a93', '#3a6fe0', '#e5383f'], 2)).box(-w / 2 + ((i + 0.5) * w) / 7, h + 0.15, 0.2, w / 7, 0.1, d * 1.35, 0, 0.22);
      for (let i = 0; i < 6; i++) m.paint(['#e8584a', '#ffb534', '#7da24f'][i % 3], 0.1).rock(-w * 0.38 + i * w * 0.15, 1.35, d * 0.25, 0.22, 0.2, 0.22, i, i, 0.2);
      break;
    }
    case 'lamp':
      m.paint(INK).cyl(0, -0.5, 0, 0.14, 0.08, h + 0.4, 6);
      m.soft().box(0, h - 0.15, 0.35, 0.08, 0.08, 0.8);
      lit.paint(home.glow, 0.03).box(0, h - 0.5, 0.7, 0.34, 0.45, 0.34);
      m.paint(INK).cyl(0, h - 0.27, 0.7, 0.34, 0, 0.25, 4, true, PI / 4);
      break;
    case 'pole': {
      m.paint('#6e5142', 0.08).cyl(0, -1, 0, 0.17, 0.12, h + 1, 6);
      m.box(0, h - 0.55, 0, 2, 0.14, 0.14);
      m.paint(BONE);
      for (const s of [-1, 1]) m.box(s * 0.85, h - 0.38, 0, 0.12, 0.2, 0.12);
      if (p.to) {
        m.soft().world().paint('#3a2f38', 0.02);
        const [tx, ty, tz] = p.to;
        for (const s of [-1, 1]) {
          const ox = dcos(p.yaw) * 0.85 * s;
          const oz = -dsin(p.yaw) * 0.85 * s;
          let q = [p.x + ox, p.y + h - 0.3, p.z + oz];
          for (let i = 1; i <= 6; i++) {
            const t = i / 6;
            const r = [p.x + ox + (tx - p.x) * t, p.y + h - 0.3 + (ty + 0.3 - p.y - h + 0.3) * t - dsin(t * PI) * 1.1, p.z + oz + (tz - p.z) * t];
            m.beam(q[0], q[1], q[2], r[0], r[1], r[2], 0.045);
            q = r;
          }
        }
      }
      break;
    }
    case 'cart':
      m.paint(PLANK, 0.08).box(0, 0.85, 0, w, 0.12, d);
      for (const s of [-1, 1]) {
        m.box(s * w * 0.5, 1.15, 0, 0.1, 0.55, d);
        m.paint(WOOD).block(s * (w * 0.5 + 0.18), 0.62, -0.3, 0.12, 1.1, 1.1).soft();
        for (let i = 0; i < 8; i++) m.box(s * (w * 0.5 + 0.18), 0.62 + dsin(i * 0.785) * 0.52, -0.3 + dcos(i * 0.785) * 0.52, 0.12, 0.14, 0.46, 0, -i * 0.785 + PI / 2);
        m.box(s * (w * 0.5 + 0.18), 0.62, -0.3, 0.08, 1, 0.1).box(s * (w * 0.5 + 0.18), 0.62, -0.3, 0.08, 0.1, 1);
        m.beam(s * 0.5, 0.85, d * 0.5, s * 0.4, 0.25, d * 0.5 + 1.7, 0.1);
        m.hard().paint(PLANK, 0.08);
      }
      m.paint('#e2bd62', 0.1).rock(0, 1.35, -0.2, w * 0.42, 0.55, d * 0.4, 0, p.seed * 20, 0.4);
      break;
    case 'fire':
      m.paint(look.rock[0], 0.1);
      for (let i = 0; i < 8; i++) m.rock(dsin(i * 0.785) * 1.1, 0.12, dcos(i * 0.785) * 1.1, 0.28, 0.24, 0.28, i, i, 0.3);
      m.paint('#4a3530');
      for (let i = 0; i < 4; i++) m.beam(dsin(i * 1.57) * 0.7, 0.1, dcos(i * 1.57) * 0.7, 0, 0.75, 0, 0.18);
      lit.paint('#ff7a2b', 0.08).cyl(0, 0.15, 0, 0.45, 0, 1.3, 5);
      lit.paint('#ffd257', 0.05).cyl(0.05, 0.15, 0.05, 0.26, 0, 0.85, 5, true, 0.5);
      break;
    case 'trestle': {
      // One bay of a wooden bridge. The deck itself is an obstacle; these are the legs and rails.
      m.paint(WOOD, 0.08);
      const slope = h;
      for (const s of [-1, 1]) {
        const x = (s * w) / 2;
        m.beam(x, 0.95 - (slope * d) / 2, -d / 2, x, 0.95 + (slope * d) / 2, d / 2, 0.14);
        m.beam(x, 0.5 - (slope * d) / 2, -d / 2, x, 0.5 + (slope * d) / 2, d / 2, 0.1);
        m.soft().box(x, 0.45, 0, 0.16, 1.25, 0.16).hard();
        m.beam(x, -0.6 - (slope * d) / 2, -d / 2, x, -0.6 + (slope * d) / 2, d / 2, 0.32);
      }
      if (p.seed % 2 === 0) {
        const low = -Math.min(14, p.y + 5.5);
        for (const s of [-1, 1]) m.beam(s * w * 0.4, -0.5, 0, s * w * 0.52, low, 0, 0.42);
        m.box(0, -0.85, 0, w, 0.4, 0.4);
        m.beam(-w * 0.41, -1, 0, w * 0.47, low * 0.6, 0, 0.2);
        m.beam(w * 0.41, -1, 0, -w * 0.47, low * 0.6, 0, 0.2);
      }
      break;
    }
    case 'wreck': {
      // What is left of the bridge between the two banks: snapped planks, leaning posts, a sagging far end.
      const drop = -(p.y + 5);
      m.paint(WOOD, 0.1);
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
        const f = d * (0.12 + i * 0.36);
        const top = i === 1 ? -4.5 - rnd(i + s) * 1.5 : -1.7 - rnd(i * 3 + s) * 1.6;
        if (drop > top - 1) continue;
        m.beam(s * w * 0.44 + (rnd(i + 9) - 0.5), top, f, s * w * 0.52, drop, f + (rnd(i + s * 2) - 0.5) * 2.4, 0.42);
      }
      m.beam(-w * 0.44, -3.1, d * 0.12, w * 0.5, -4.6, d * 0.12, 0.26);
      // Snapped planks hanging off the lip
      for (let i = 0; i < 8; i++) {
        const l = 0.5 + rnd(i + 20) * 1.5;
        m.paint(i % 2 ? PLANK : '#a87650', 0.08).box(-w / 2 + ((i + 0.5) * w) / 8, -0.75 - l * 0.16, -0.3 + l * 0.4, w / 8 - 0.1, 0.14, l, (rnd(i) - 0.5) * 0.3, 0.35 + rnd(i + 5) * 0.5);
      }
      // The far end, drooping into the gap
      const y = ground(p.x + dsin(p.yaw) * (d + 4), p.z + dcos(p.yaw) * (d + 4)) - p.y;
      for (let i = 0; i < 6; i++) {
        if (i === 1 || (i === 0 && p.seed > 0.5)) continue;
        const f = d - 3.2 + i * 0.85;
        m.paint(i % 2 ? PLANK : '#a87650', 0.08).box((rnd(i + 40) - 0.5) * 0.7, y - 0.62 - Math.max(0, 5 - i) * 0.24, f, w * (0.8 + rnd(i + 30) * 0.2), 0.16, 0.7, (rnd(i + 50) - 0.5) * 0.16, -0.2);
      }
      m.paint(WOOD, 0.1);
      for (const s of [-1, 1]) m.beam(s * w * 0.4, y - 0.35, d + 1.5, s * w * 0.42, y - 2.4, d - 3.4, 0.3);
      break;
    }
    case 'cave':
      cave(p, look, map, m, lit);
      break;
    default:
      drawSet(p, look, map, m, lit, ground);
      break;
  }
}

/** A cave: a rough vault over the road, and at both ends a face of rock with an arch in it. The hill on top is ground. */
function cave(p: Prop, look: Look, map: MapData, m: Shapes, lit: Shapes): void {
  const [from, to] = p.span!;
  const { road, roadY, roadHalf: half } = p.way ?? map;
  m.world();
  lit.world();
  const SEG = 9;
  /** A cross-section `f` metres past road point i: where it is, which way is right, which way is on. */
  const frame = (i: number, f = 0): { x: number; y: number; z: number; rx: number; rz: number; seed: number } => {
    const k = Math.max(1, Math.min(road.length / 2 - 2, i));
    const dx = road[k * 2 + 2] - road[k * 2 - 2];
    const dz = road[k * 2 + 3] - road[k * 2 - 1];
    const l = Math.sqrt(dx * dx + dz * dz);
    return { x: road[k * 2] + (dx / l) * f, y: roadY[k], z: road[k * 2 + 1] + (dz / l) * f, rx: dz / l, rz: -dx / l, seed: i + f * 0.2 };
  };
  type Frame = ReturnType<typeof frame>;
  const spot = (c: Frame, lat: number, y: number): number[] => [c.x + c.rx * lat, y, c.z + c.rz * lat];
  const ring = (c: Frame): number[][] => {
    const out: number[][] = [];
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * PI;
      const rough = noise2(c.seed * 0.83, s * 1.31, 21) - 0.5;
      const lat = Math.sign(dcos(a)) * dpow(Math.abs(dcos(a)), 0.7) * (half + 3.3 + rough * 1.3);
      out.push([...spot(c, lat, c.y + dpow(dsin(a), 0.62) * (9.1 + rough * 1.2) - (s === 0 || s === SEG ? 2.5 : 0)), lat]);
    }
    return out;
  };
  const { top } = map.roof!;
  /** The hill above a point, read just inside the mouth. */
  const hill = (x: number, z: number, y: number): number => {
    const [gx, gz] = [(x + HALF) / CELL, (z + HALF) / CELL];
    const [i, j] = [Math.floor(gx), Math.floor(gz)];
    const [fx, fz, k] = [gx - i, gz - j, j * (CELLS + 1) + i];
    const [a, b, c, d] = [top[k], top[k + 1], top[k + CELLS + 1], top[k + CELLS + 2]];
    const h = fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    return h > y ? h : y;
  };
  /** Rock this thick round the vault, but never sticking out of the grass. */
  const SHELL = 1.2;
  const behind = (c: Frame, v: number[]): number[] => {
    const mid = c.y + 3.5;
    const [a, u] = [v[3], v[1] - mid];
    const l = Math.sqrt(a * a + u * u) || 1;
    const [x, , z] = spot(c, a + (a / l) * SHELL, 0);
    const y = v[1] + (u / l) * SHELL;
    return [x, u > 0 ? Math.max(v[1] + 0.1, Math.min(y, hill(x, z, v[1]) - 0.1)) : y, z];
  };
  const frames = [frame(from, -MOUTH), ...Array.from({ length: to - from + 1 }, (_, i) => frame(from + i)), frame(to, MOUTH)];
  let inner = ring(frames[0]);
  frames.forEach((c, i) => {
    if (i === 0) return;
    const a = ring(c);
    const last = frames[i - 1];
    for (let s = 0; s < SEG; s++) {
      m.paint(look.rock[2], 0.12).quad(a[s], a[s + 1], inner[s + 1], inner[s]);
      m.hull([a[s], a[s + 1], inner[s + 1], inner[s], behind(c, a[s]), behind(c, a[s + 1]), behind(last, inner[s + 1]), behind(last, inner[s])]);
    }
    if (i % 3 === 2 && i < frames.length - 1) {
      // Lanterns, so you can see the way
      for (const s of [1, SEG - 1]) {
        const [x, y, z] = spot(c, a[s][3] * 0.86, c.y + 4.4);
        m.soft().paint('#3a2f38').box(x, y + 0.4, z, 0.5, 0.12, 0.5).hard();
        lit.paint('#ffd27a', 0.04).box(x, y, z, 0.38, 0.6, 0.38);
      }
    }
    inner = a;
  });

  for (const [c, way] of [[frames[0], 1], [frames[frames.length - 1], -1]] as const) {
    const arch = ring(c);
    // Left foot, over the arch, right foot; then straight up to the grass
    const low: number[][] = [spot(c, half + 7, c.y - 3), spot(c, arch[0][3], c.y - 3), ...arch, spot(c, arch[SEG][3], c.y - 3), spot(c, -half - 7, c.y - 3)];
    // Broken rock: pushed out here and there, but true to the arch below and the grass above
    const [ox, oz] = [c.rz * way, -c.rx * way];
    const column = (v: number[]): number[][] => {
      const high = Math.max(v[1] + 0.02, hill(v[0], v[2], v[1]) + 0.04);
      return [0, 1, 2, 3, 4].map((r) => {
        const y = v[1] + ((high - v[1]) * r) / 4;
        const k = r === 0 || r === 4 ? 0 : noise2(v[0] * 0.45 + v[2] * 0.45, y * 0.4 + c.seed, 9) * Math.min(1.7, (high - v[1]) * 0.3);
        return [v[0] + ox * k, y, v[2] + oz * k];
      });
    };
    for (let s = 0; s + 1 < low.length; s++) for (let q = 0; q < 2; q++) {
      const at = (t: number): number[] => [0, 1, 2].map((e) => low[s][e] + (low[s + 1][e] - low[s][e]) * t);
      const [a, b] = [column(at(q / 2)), column(at((q + 1) / 2))];
      m.paint(look.rock[2], 0.05);
      const back = ([x, y, z]: number[]): P3 => [x - ox * SHELL, y, z - oz * SHELL];
      m.hull([...a, ...b, back(a[0]), back(a[4]), back(b[0]), back(b[4])]);
      for (let r = 0; r < 4; r++) way > 0 ? m.quad(b[r], b[r + 1], a[r + 1], a[r]) : m.quad(a[r], a[r + 1], b[r + 1], b[r]);
    }
    // Boulders half sunk into the edge of the hill, and piled up at both feet
    for (let s = 0; s < 9; s++) {
      const lat = (s / 4 - 1) * (half + 6.5) + (noise2(s * 3.1, c.seed, 6) - 0.5) * 1.6;
      const size = 1.1 + noise2(s * 2.2, c.seed, 5) * 1.5;
      const [x, , z] = spot(c, lat, 0);
      // Under a cliff there is no edge for them to lie on
      if (hill(x, z, c.y + 9.5) > c.y + 15.5) continue;
      m.paint(look.rock[s % 3], 0.1).rock(x, hill(x, z, c.y + 9.5) - size * 0.25, z, size * 1.25, size * 0.8, size, s * 1.7, s * 3 + from, 0.4);
    }
    for (const side of [-1, 1]) for (const [out, up, size] of [[5.4, 0.5, 2.5], [6.4, 3.4, 2.6], [8.6, 1, 2.9]]) {
      const [x, y, z] = spot(c, side * (half + out), c.y + up);
      m.paint(look.rock[(from + Math.round(up)) % 3], 0.1).rock(x, y, z, size, size * 1.1, size, from + up, from * 7 + out * side, 0.4);
    }
  }
}
