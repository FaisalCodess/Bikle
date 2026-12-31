import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Look } from '../gen/looks';
import { HALF, type MapData } from '../gen/map';
import { Rng, noise2 } from '../sim/rng';
import { Mesher } from './mesher';
import { coloured, sway } from './plants';
import { drawSet } from '../gen/shape/sets';

const WHITE = '#fbf6ee';
const INK = '#2c2433';
const GLASS = '#34445c';
const TEAK = '#b98355';
const RED = '#e2503c';
const FLAGS = ['#ff6a2b', '#1d9a93', '#e5383f', '#3a6fe0', '#ffb534', '#f27aa5'];

/** Collects things that float: each drifts round a circle of its own, bobbing as it goes. The motion happens on the graphics card. */
export class Afloat {
  readonly m = new Mesher();
  readonly lit = new Mesher();
  private readonly loops: number[][] = [[], []];
  /** Puts something on the water at height `y`, `r` metres from the middle of its circle, doing `speed` metres a second, `scale` times its size. */
  add(x: number, y: number, z: number, r: number, speed: number, turn: number, scale: number, bob: number, draw: (m: Mesher, lit: Mesher) => void): void {
    const from = [this.m.size, this.lit.size];
    const yaw = speed ? turn + Math.PI / 2 : turn;
    const [px, pz] = [x + Math.sin(turn) * r, z + Math.cos(turn) * r];
    for (const q of [this.m, this.lit]) q.frame(px, y, pz, yaw, scale);
    draw(this.m, this.lit);
    [this.m, this.lit].forEach((q, i) => {
      for (let k = from[i]; k < q.size; k += 3) this.loops[i].push(x, z, r ? speed / r : 0, bob);
    });
  }
  meshes(material: (basic: boolean) => THREE.Material): THREE.Mesh[] {
    return [this.m, this.lit].flatMap((q, i) => {
      if (q.empty) return [];
      const g = q.geometry();
      g.setAttribute('aLoop', new THREE.Float32BufferAttribute(this.loops[i], 4));
      const mesh = new THREE.Mesh(g, material(i === 1));
      mesh.frustumCulled = false;
      return [mesh];
    });
  }
}
/** The part of the vertex shader that moves them. */
export const LOOP_GLSL = `
  float turned = aLoop.z * uTime;
  vec2 arm = transformed.xz - aLoop.xy;
  transformed.xz = aLoop.xy + vec2(arm.x * cos(turned) + arm.y * sin(turned), arm.y * cos(turned) - arm.x * sin(turned));
  transformed.y += sin(uTime * 0.9 + aLoop.x * 0.7 + aLoop.y * 0.3) * aLoop.w;`;

type V3 = [number, number, number];

/** A hull along z, bow forward: `free` metres out of the water, painted in bands. Seen from both sides. */
function hull(m: Mesher, w: number, d: number, free: number, bands: string[], blunt = 0.35, sheer = 0.35): (t: number) => number {
  const n = 8;
  const wide = (t: number): number => (t < 0.12 ? 0.82 + t * 1.5 : t < blunt ? 1 : Math.pow(Math.max(0, 1 - ((t - blunt) / (1 - blunt)) ** 2.2), 0.75));
  const at = (i: number, r: number, side: number): V3 => {
    const t = i / n;
    const f = r / bands.length;
    return [side * w * 0.5 * (wide(t) * (0.72 + 0.28 * f) + 0.012), -free * 0.35 + free * 1.35 * f + (f > 0 ? free * sheer * f * t ** 3 : 0), (t - 0.5) * d + (t === 1 ? f * d * 0.05 : 0)];
  };
  for (let r = 0; r < bands.length; r++) {
    m.paint(bands[r], 0.03);
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) m.quad(at(i, r, s), at(i + 1, r, s), at(i + 1, r + 1, s), at(i, r + 1, s));
    m.quad(at(0, r, -1), at(0, r, 1), at(0, r + 1, 1), at(0, r + 1, -1));
  }
  m.paint(TEAK, 0.05);
  const top = bands.length;
  for (let i = 0; i < n; i++) m.quad(at(i, top, -1), at(i, top, 1), at(i + 1, top, 1), at(i + 1, top, -1));
  return (t) => w * wide(t);
}
/** A cabin with a dark band of windows, leaning back at the front. */
function cabin(m: Mesher, w: number, h: number, z0: number, z1: number, y: number, hex: string, rake = 0.5): void {
  const p = (x: number, f: number, front: boolean): V3 => [(x * w * (1 - f * 0.1)) / 2, y + h * f, front ? z1 - f * h * rake : z0 + f * h * 0.15];
  for (const [a, b, c] of [[0, 0.3, hex], [0.3, 0.78, GLASS], [0.78, 1, hex]] as const) {
    m.paint(c, 0.03);
    for (const s of [-1, 1]) m.quad(p(s, a, false), p(s, a, true), p(s, b, true), p(s, b, false));
    m.quad(p(-1, a, true), p(1, a, true), p(1, b, true), p(-1, b, true));
    m.quad(p(-1, a, false), p(1, a, false), p(1, b, false), p(-1, b, false));
  }
  m.paint(hex, 0.02).quad(p(-1, 1, false), p(1, 1, false), p(1, 1, true), p(-1, 1, true));
}

export type Vessel = 'motoryacht' | 'sloop' | 'dhow' | 'junk' | 'trawler' | 'freighter' | 'liner' | 'tallship' | 'iceberg' | 'buoy' | 'rowboat';

/** Draws one, bow along z, waterline at 0. */
export function vessel(kind: Vessel, rng: Rng, look: Look, map: MapData, m: Mesher, lit: Mesher): void {
  const pick = <T>(l: readonly T[]): T => l[Math.floor(rng.next() * l.length)];
  switch (kind) {
    case 'motoryacht': {
      const stripe = pick([INK, '#24476b', RED, '#1d9a93']);
      hull(m, 6.4, 27, 2.5, ['#7a2f35', stripe, WHITE, WHITE], 0.42, 0.45);
      cabin(m, 5.2, 2.3, -9, 5.5, 2.45, WHITE, 1.3);
      cabin(m, 4.2, 1.9, -6.5, 1.6, 4.7, WHITE, 1);
      m.paint(WHITE, 0.02).box(0, 7.1, -3.6, 4.4, 0.25, 4.6);
      for (const s of [-1, 1]) m.beam(s * 1.7, 6.5, -4.6, s * 0.7, 9, -5.4, 0.28);
      m.box(0, 9, -5.4, 1.9, 0.3, 0.7).beam(0, 9, -5.4, 0, 11.4, -5.8, 0.1);
      m.paint(pick(FLAGS), 0.04).box(0, 3.9, -13.2, 0.06, 1, 1.7);
      for (let i = 0; i < 5; i++) for (const s of [-1, 1]) lit.paint('#ffe6a8', 0.05).box(s * 2.62, 3.5, -7 + i * 2.2, 0.12, 0.6, 1.1);
      break;
    }
    case 'sloop': {
      hull(m, 4.4, 15, 1.5, ['#7a2f35', pick([WHITE, '#24476b', '#1d9a93', '#e5383f']), WHITE], 0.3, 0.3);
      cabin(m, 2.5, 0.9, -3.4, 1.8, 1.5, WHITE, 1);
      const tall = 19;
      m.paint(WHITE, 0.03).cyl(0, 1.3, 1.4, 0.16, 0.09, tall, 6).beam(0, 3, 1.4, 0.7, 3.1, -6.4, 0.2);
      const sail = (a: V3, b: V3, c: V3, belly: number, hex: string): void => {
        // Three strips, pushed out in the middle by the wind
        const mix = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t + belly * Math.sin(t * Math.PI) * 0.5, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
        const rows = [0, 0.33, 0.68, 1].map((t) => [mix(a, c, t), mix(b, c, t)].map((v, i): V3 => (i ? v : [v[0] + belly * (1 - t) * 0.2, v[1], v[2]])));
        for (let i = 0; i < 3; i++) m.paint(i === 2 ? hex : WHITE, 0.03).quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]);
      };
      const hue = pick(FLAGS);
      sail([0.7, 3.3, -6.2], [0, 3.3, 1.2], [0, tall, 1.2], 1.1, hue);
      sail([0.9, 2.6, 1.8], [0, 2.4, 7.6], [0, tall - 2.5, 1.6], 1.3, hue);
      break;
    }
    case 'dhow': {
      hull(m, 5, 18, 2.2, ['#4a3328', '#7a5540', '#9a6a48', pick(FLAGS)], 0.36, 0.9);
      m.paint('#6e4d3a').cyl(0, 1.5, 1.5, 0.26, 0.16, 12, 6).beam(0.5, 4, 8.5, -0.4, 18.5, -6.4, 0.26);
      const [a, b, c, e]: V3[] = [[0.5, 4.2, 8.2], [-0.3, 18, -6], [2.2, 4.6, -6.6], [2.4, 9.5, -1.6]];
      m.paint('#fff3dc', 0.03).tri(...a, ...b, ...e);
      m.tri(...a, ...e, ...c);
      m.tri(...e, ...b, ...c);
      m.paint('#9a6a48', 0.05).box(0, 3.1, -7, 3.6, 1.8, 3);
      break;
    }
    case 'junk': {
      hull(m, 6, 20, 2.4, ['#4a3328', '#6e4d3a', '#8a4a3c', '#b8483a'], 0.45, 0.8);
      m.paint('#8a4a3c', 0.05).box(0, 3.8, -8, 4.6, 2.6, 3.8).paint('#3f5a6b').gable(0, 0, 1, 0.1);
      const cloth = pick(['#c9483a', '#e0893f', '#d9b25a']);
      for (const [z, tall, w] of [[4.4, 13, 7], [-2.6, 16, 9]]) {
        m.paint('#5d3d31').cyl(0, 2, z, 0.24, 0.14, tall + 1, 6);
        // Battens fan out towards the back
        for (let i = 0; i < 5; i++) {
          const [y0, y1] = [3.6 + (i * (tall - 4)) / 5, 3.6 + ((i + 1) * (tall - 4)) / 5];
          const [w0, w1] = [w * (1 - i * 0.07), w * (1 - (i + 1) * 0.07)];
          m.paint(cloth, 0.07).quad([0.3, y0, z + w0 * 0.25], [1.2, y0 + 0.9, z - w0 * 0.75], [1.2, y1 + 0.9, z - w1 * 0.75], [0.3, y1, z + w1 * 0.25]);
          m.paint('#5d3d31').beam(0.32, y0, z + w0 * 0.26, 1.24, y0 + 0.9, z - w0 * 0.77, 0.14);
        }
      }
      for (const s of [-1, 1]) lit.paint('#ffb04a', 0.05).box(s * 2.1, 5.9, -9.6, 0.6, 0.8, 0.6);
      break;
    }
    case 'trawler': {
      const hue = pick(['#24668f', '#b8402f', '#2f7d5c', '#d9822b']);
      hull(m, 6.2, 19, 2.6, ['#7a2f35', hue, hue, WHITE], 0.4, 0.8);
      cabin(m, 4, 3, 0.4, 4.6, 2.6, WHITE, 0.15);
      m.paint(hue).box(0, 5.75, 2.4, 4.6, 0.25, 5).cyl(0, 5.8, 1, 0.5, 0.5, 1.5, 7);
      m.paint('#e8d6b0').cyl(0, 2.6, -2.6, 0.2, 0.12, 9.5, 6);
      for (const s of [-1, 1]) m.beam(0, 4.4, -2.8, s * 6.2, 9.4, -4.6, 0.16).beam(s * 6.2, 9.4, -4.6, s * 6, 0.4, -5, 0.05);
      m.beam(-1.9, 2.4, -8.4, -1.6, 6.2, -8.4, 0.22).beam(1.9, 2.4, -8.4, 1.6, 6.2, -8.4, 0.22).beam(-1.6, 6.2, -8.4, 1.6, 6.2, -8.4, 0.22);
      for (let i = 0; i < 4; i++) m.paint(['#ff6a2b', '#ffb534'][i % 2], 0.06).box(-1.4 + (i % 2) * 2.6, 3.1, -4.4 - (i >> 1) * 1.7, 1.2, 0.9, 1.2);
      lit.paint('#fff0b8', 0).box(0, 12.2, -2.6, 0.5, 0.5, 0.5);
      break;
    }
    case 'freighter': {
      const hue = pick(['#24476b', '#8d3527', '#2f5d4e', '#3a3444']);
      hull(m, 21, 132, 8.5, ['#8a2f2f', hue, hue, hue], 0.72, 0.25);
      // Boxes from everywhere
      for (let z = 0; z < 7; z++) for (let x = 0; x < 4; x++) for (let y = 0; y < 2 + Math.floor(rng.next() * 3); y++) {
        m.paint(pick(['#d9582f', '#2a86a0', '#e0b13a', '#7f9f4a', '#b8483a', '#8a94a3', '#f0e4d0']), 0.05).box((x - 1.5) * 4.7, 10.3 + y * 3.5, -30 + z * 13, 4.4, 3.3, 12.2);
      }
      for (let i = 0; i < 5; i++) cabin(m, i === 4 ? 22 : 17, 3.2, -58, -44, 8.4 + i * 3.2, WHITE, 0);
      m.paint(hue).box(0, 27, -55, 5, 6, 5).paint('#ffb534').box(0, 28.4, -55, 5.1, 1.4, 5.1);
      m.paint(WHITE).cyl(0, 9, 57, 0.5, 0.3, 13, 6);
      for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) if (rng.next() < 0.6) lit.paint('#ffe0a0', 0.05).box(-7 + k * 2.8, 10 + i * 3.2, -43.8, 1.3, 1, 0.3);
      break;
    }
    case 'liner': {
      hull(m, 24, 156, 10, ['#8a2f2f', '#24476b', WHITE, WHITE], 0.62, 0.35);
      for (let i = 0; i < 6; i++) {
        const [z0, z1] = [-66 + i * 3, 46 - i * 6];
        m.paint(WHITE, 0.02).box(0, 11.8 + i * 3.2, (z0 + z1) / 2, 21 - i * 0.8, 3, z1 - z0);
        m.paint('#d8dfe6', 0.02).box(0, 13.4 + i * 3.2, (z0 + z1) / 2, 22.4 - i * 0.8, 0.35, z1 - z0 + 1.6);
        for (let z = z0 + 3; z < z1 - 2; z += 4.2) for (const s of [-1, 1]) (rng.next() < 0.65 ? lit.paint('#ffe0a0', 0.06) : m.paint(GLASS, 0.05)).box(s * (10.55 - i * 0.4), 11.9 + i * 3.2, z, 0.3, 1.4, 2.3);
      }
      const hue = pick(FLAGS);
      for (const z of [-34, -14]) m.paint(hue, 0.03).cyl(0, 30, z, 4, 3.2, 9, 8).paint(INK).cyl(0, 39, z, 3.3, 3.1, 1.6, 8);
      for (let i = 0; i < 8; i++) for (const s of [-1, 1]) m.paint('#ff8a3d', 0.03).box(s * 12.2, 13, -50 + i * 11, 1.6, 1.8, 6);
      break;
    }
    case 'tallship':
      drawSet({ kind: 'galleon', x: 0, y: 0, z: 0, yaw: 0, w: 13, h: 6.4, d: 46, seed: rng.next() }, look, map, m, lit, () => 0);
      // Drawn for boarding, she has one mast; at sea she wants another
      m.paint('#6e4d3a').cyl(0, 5, -6, 0.55, 0.3, 27, 7);
      for (let i = 0; i < 3; i++) m.paint(i % 2 ? '#f0dcc0' : '#fff3dc', 0.03).quad([-8 + i * 2, 11 + i * 7, -4], [8 - i * 2, 11 + i * 7, -4], [7.4 - i * 2, 17 + i * 6.6, -5.4], [-7.4 + i * 2, 17 + i * 6.6, -5.4]);
      break;
    case 'iceberg': {
      const n = 3 + Math.floor(rng.next() * 3);
      for (let i = 0; i < n; i++) m.paint(pick(['#dcebf4', '#c4deec', '#f4fafc']), 0.05).rock(rng.range(-7, 7), rng.range(-1, 2), rng.range(-7, 7), rng.range(4, 9), rng.range(4, 13), rng.range(4, 9), rng.next() * 6, rng.next() * 90, 0.25);
      break;
    }
    case 'buoy': {
      const hue = rng.next() < 0.5 ? RED : '#2f8f5c';
      m.paint(hue, 0.04).cyl(0, -0.4, 0, 1.1, 1.1, 1.1, 8).cyl(0, 0.7, 0, 0.75, 0.3, 2.3, 6).paint(WHITE).cyl(0, 1.5, 0, 0.62, 0.5, 0.6, 6);
      lit.paint('#ffe08a', 0).box(0, 3.2, 0, 0.4, 0.4, 0.4);
      break;
    }
    case 'rowboat': {
      hull(m, 1.7, 4.4, 0.6, ['#6e4d3a', pick(FLAGS), '#c9955f'], 0.4, 0.3);
      m.paint('#8a6047').box(0, 0.68, -0.5, 1.5, 0.08, 0.4).box(0, 0.68, 0.7, 1.3, 0.08, 0.4);
      for (const s of [-1, 1]) m.paint('#e8d6b0').beam(s * 0.5, 0.8, 0.2, s * 2.1, 0.05, -1, 0.09);
    }
  }
}

/** Which ships call at which islands. */
const FLEETS: Record<MapData['theme'], Vessel[]> = {
  meadow: ['sloop', 'motoryacht', 'sloop', 'trawler', 'sloop'],
  copper: ['sloop', 'trawler', 'tallship', 'motoryacht', 'trawler'],
  desert: ['dhow', 'motoryacht', 'dhow', 'sloop', 'dhow'],
  frost: ['trawler', 'iceberg', 'trawler', 'iceberg', 'sloop'],
  ember: ['tallship', 'dhow', 'junk', 'tallship', 'dhow'],
  blossom: ['junk', 'sloop', 'junk', 'motoryacht', 'junk'],
  jungle: ['motoryacht', 'sloop', 'dhow', 'motoryacht', 'sloop'],
  moor: ['tallship', 'trawler', 'sloop', 'iceberg', 'trawler'],
};
/** Metres of sea each needs around it. */
const ROOM: Record<Vessel, number> = { motoryacht: 18, sloop: 12, dhow: 13, junk: 15, trawler: 13, freighter: 80, liner: 90, tallship: 32, iceberg: 16, buoy: 3, rowboat: 3 };

/** Ships between the islands on the horizon, and a few at anchor just off the coast. `taken`: islands out there, as x, z, radius. */
export function launchFleet(map: MapData, look: Look, taken: [number, number, number][], sea: Afloat): void {
  const rng = new Rng(map.spec.seed ^ 0xb0a7);
  const kinds = FLEETS[map.theme].filter((k) => k !== 'iceberg' || map.theme === 'frost');
  const berths: [number, number, number][] = [];
  const open = (x: number, z: number, r: number): boolean => !taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < tr * 1.25 + r) && !berths.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < tr + r + 25);
  const sail = (kind: Vessel, near: number, far: number, scale: number, speed: number): void => {
    for (let tries = 0; tries < 30; tries++) {
      const circle = speed ? rng.range(35, 90) * (kind === 'freighter' || kind === 'liner' ? 2 : 1) : 0;
      const room = circle + ROOM[kind] * scale;
      const a = rng.range(0, Math.PI * 2);
      const l = rng.range(near, far);
      const [x, z] = [Math.sin(a) * l, Math.cos(a) * l];
      if (l - room < 545 || !open(x, z, room)) continue;
      berths.push([x, z, room]);
      return sea.add(x, 0, z, circle, speed * (rng.next() < 0.5 ? -1 : 1) * rng.range(0.7, 1.2), rng.range(0, 6.28), scale, 0.22 * scale, (m, lit) => {
        vessel(kind, rng, look, map, m, lit);
      });
    }
  };
  // Big ones far out, so there is always something on the horizon
  if (!look.lava) {
    sail('freighter', 900, 1500, 1, 5);
    if (rng.next() < 0.6) sail('freighter', 1100, 1900, 1.1, 5);
    if (map.theme !== 'frost' && map.theme !== 'moor') sail('liner', 900, 1500, 1, 4);
  } else for (let i = 0; i < 2; i++) sail('tallship', 900, 1400, 2, 4);
  for (let i = 0; i < 28; i++) sail(kinds[i % kinds.length], 600, i < 17 ? 900 : 1300, rng.range(1.5, 2.1), kinds[i % kinds.length] === 'iceberg' ? 0 : 3.4);

  // Off the coast, in deep water, well away from anywhere you might ride or jump
  const clear = (x: number, z: number, r: number): boolean => {
    for (let k = 0; k < 16; k++) for (const f of [0.5, 1]) {
      const [px, pz] = [x + Math.sin(k * 0.3927) * r * f, z + Math.cos(k * 0.3927) * r * f];
      if (Math.abs(px) > HALF - 3 || Math.abs(pz) > HALF - 3) continue;
      if (height(map, px, pz) > -3) return false;
    }
    return ![map.road, ...map.cuts.map((c) => c.path)].some((p) => {
      for (let i = 0; i < p.length; i += 4) if ((p[i] - x) ** 2 + (p[i + 1] - z) ** 2 < (r + 38) ** 2) return true;
      return false;
    });
  };
  for (const [kind, most, scale] of [[kinds[0], 3, 1], [kinds[1], 3, 1], [look.lava ? 'buoy' : 'sloop', 4, 0.9], ['buoy', 8, 1]] as [Vessel, number, number][]) {
    for (let tries = 0, made = 0; tries < 160 && made < most; tries++) {
      const [x, z] = [rng.range(-500, 500), rng.range(-500, 500)];
      const r = ROOM[kind] * scale + 6;
      if (!clear(x, z, r) || !open(x, z, r - 12)) continue;
      berths.push([x, z, r]);
      sea.add(x, 0, z, 0, 0, rng.range(0, 6.28), scale, kind === 'buoy' ? 0.16 : 0.1, (m, lit) => {
        vessel(kind, rng, look, map, m, lit);
      });
      made++;
    }
  }
}

function height(map: MapData, x: number, z: number): number {
  const row = map.cells + 1;
  const [i, j] = [x, z].map((v) => Math.max(0, Math.min(map.cells, Math.round((v + HALF) / map.cellSize))));
  return map.heights[j * row + i];
}

// --- What grows and lives in the water ---

const tris = (p: number[]): THREE.BufferGeometry => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
/** A flat blade through points, with a width at each. */
const ribbon = (at: V3[], wide: number[], side: number): THREE.BufferGeometry => {
  const [cx, cz] = [Math.cos(side), Math.sin(side)];
  const p: number[] = [];
  const e = (i: number, s: number): V3 => [at[i][0] + cx * wide[i] * s, at[i][1], at[i][2] + cz * wide[i] * s];
  for (let i = 0; i + 1 < at.length; i++) p.push(...e(i, -1), ...e(i, 1), ...e(i + 1, -1), ...e(i + 1, -1), ...e(i, 1), ...e(i + 1, 1));
  return tris(p);
};

function reeds(look: Look, cold: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const greens = cold ? ['#b9a67a', '#cbb98c'] : [look.blade[0], look.leaves[2], look.blade[1]];
  for (let i = 0; i < 11; i++) {
    const [a, r, h] = [i * 2.4, 0.12 + (i % 4) * 0.13, 1.1 + ((i * 7) % 5) * 0.22];
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    parts.push(coloured(ribbon([[x, -0.4, z], [x * 1.3, h * 0.55, z * 1.3], [x * 2.1, h, z * 2.1]], [0.05, 0.045, 0.004], a), greens[i % greens.length], 0.1, i + 1));
  }
  for (let i = 0; i < 4; i++) {
    const [x, z, h] = [Math.sin(i * 1.9) * 0.32, Math.cos(i * 1.9) * 0.32, 1.7 + i * 0.16];
    parts.push(coloured(new THREE.CylinderGeometry(0.018, 0.022, h + 0.4, 4).translate(x, h / 2 - 0.2, z), greens[0], 0.05, 30 + i));
    parts.push(coloured(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 6).translate(x, h - 0.1, z), cold ? '#efe9e0' : '#6b4330', 0.06, 40 + i));
  }
  return mergeGeometries(parts);
}
/** One metre tall, stretched to the depth of the water; its top leaves lie on the surface. */
function kelp(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tones = ['#5f7a2f', '#7d8a34', '#48692f', '#96953f'];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05;
    const [x, z] = [Math.sin(a) * 0.45, Math.cos(a) * 0.45];
    const w = (k: number): number => Math.sin(k * 1.9 + i) * 0.13;
    parts.push(coloured(ribbon([0, 0.25, 0.5, 0.75, 1].map((y, k): V3 => [x + w(k), y, z + w(k + 2)]), [0.1, 0.16, 0.17, 0.15, 0.1], a), tones[i % 4], 0.1, i + 1));
    const long = 0.8 + (i % 3) * 0.35;
    const top = [0, 0.4, 0.75, 1].map((t, k): V3 => [x + w(4) + Math.sin(a + t * 0.7) * long * t, 1.015 + (k === 1 ? 0.02 : 0), z + w(6) + Math.cos(a + t * 0.7) * long * t]);
    parts.push(coloured(ribbon(top, [0.08, 0.19, 0.15, 0.02], a + Math.PI / 2 + 1.57), tones[(i + 1) % 4], 0.1, i + 9));
  }
  return mergeGeometries(parts);
}
function seagrass(look: Look): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const [a, r, h] = [i * 2.4, 0.08 * Math.sqrt(i) * 2.2, 0.55 + ((i * 5) % 7) * 0.08];
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    parts.push(coloured(ribbon([[x, 0, z], [x + Math.sin(i) * 0.08, h * 0.5, z + 0.05], [x + Math.sin(i) * 0.2, h, z + 0.12]], [0.05, 0.05, 0.01], a), ['#3f8a5a', '#5aa35a', look.leaves[0]][i % 3], 0.1, i + 1));
  }
  return mergeGeometries(parts);
}
function lilies(look: Look): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  [[0, 0, 0.62], [0.95, 0.35, 0.46], [-0.5, 0.92, 0.5], [0.35, -0.95, 0.38], [-0.95, -0.25, 0.34]].forEach(([x, z, r], i) => {
    parts.push(coloured(new THREE.CircleGeometry(r, 10, i * 1.3, 5.75).rotateX(-Math.PI / 2).translate(x, 0.035 + i * 0.004, z), ['#5a9a4a', '#6fae52', '#4b8a4c'][i % 3], 0.06, i + 1));
  });
  for (const [x, z, k] of [[0.1, 0.05, 1], [-0.5, 0.95, 0.7]]) {
    const hue = look.flowers[k === 1 ? 0 : look.flowers.length - 1];
    for (let i = 0; i < 7; i++) parts.push(coloured(new THREE.ConeGeometry(0.09 * k, 0.36 * k, 4).translate(0, 0.18 * k, 0).rotateX(0.75).rotateY(i * 0.8976).translate(x, 0.07, z), hue, 0.05, i + 20));
    parts.push(coloured(new THREE.IcosahedronGeometry(0.08 * k, 0).translate(x, 0.16 * k, z), '#ffc94a', 0.04, 31));
  }
  return mergeGeometries(parts);
}
function floes(): THREE.BufferGeometry {
  return mergeGeometries([[0, 0, 0.9], [1.35, 0.5, 0.6], [-0.7, 1.2, 0.5]].map(([x, z, r], i) => coloured(new THREE.CylinderGeometry(r, r * 0.92, 0.22, 6 + i).rotateY(i).scale(1, 1, 0.8).translate(x, 0.03, z), ['#f2f8fb', '#dcecf4', '#e8f3f8'][i], 0.04, i + 1)));
}
function stones(look: Look): THREE.BufferGeometry {
  return mergeGeometries([[0, 0, 0.55], [0.8, 0.3, 0.36], [-0.35, 0.75, 0.3]].map(([x, z, r], i) => coloured(new THREE.IcosahedronGeometry(r, 0).rotateY(i * 2).scale(1.2, 0.75, 1).translate(x, r * 0.25, z), look.rock[i], 0.08, i + 1)));
}

/** Plants, stones and animals of the lakes and the shallows. Nothing here can be bumped into. */
export function fillWaters(map: MapData, look: Look, ground: (x: number, z: number) => number, sea: Afloat): THREE.Object3D[] {
  const rng = new Rng(map.spec.seed ^ 0xf15b);
  const cold = map.theme === 'frost';
  const spots: Record<'reeds' | 'kelp' | 'seagrass' | 'pads' | 'stones', number[][]> = { reeds: [], kelp: [], seagrass: [], pads: [], stones: [] };
  const turn = (): number => rng.range(0, 6.28);
  for (const p of map.ponds) {
    const hot = look.lava || p.fire;
    const deep = (x: number, z: number): number => p.level - ground(x, z);
    const somewhere = (): [number, number] => {
      const [a, l] = [turn(), Math.sqrt(rng.next()) * p.r];
      return [p.x + Math.sin(a) * l, p.z + Math.cos(a) * l];
    };
    const size = Math.min(3, (p.r / 17) ** 2);
    for (let i = 0; i < 260 * size; i++) {
      const [x, z] = somewhere();
      const d = deep(x, z);
      const patch = noise2(x / 5, z / 5, 61);
      if (hot) {
        if (d > 0 && d < 0.9 && rng.next() < 0.25) spots.stones.push([x, p.level - d, z, turn(), rng.range(0.7, 1.7), 1]);
      } else if (d > -0.25 && d < 0.4) {
        if (patch > 0.42 && rng.next() < 0.8) spots.reeds.push([x, p.level - d, z, turn(), rng.range(0.8, 1.25), 1]);
        else if (rng.next() < 0.25) spots.stones.push([x, p.level - d, z, turn(), rng.range(0.4, 1.1), 1]);
      } else if (d >= 0.4 && d < 7) {
        const q = rng.next();
        if (q < 0.3 && patch > 0.45) spots.pads.push([x, p.level, z, turn(), rng.range(0.7, 1.35), 1]);
        else if (q < 0.5 && d > 0.9 && patch < 0.5) spots.kelp.push([x, p.level - d, z, turn(), rng.range(0.7, 1.2), d]);
        else if (q < 0.95) spots.seagrass.push([x, p.level - d, z, turn(), rng.range(0.8, 1.7), 1]);
        else spots.stones.push([x, p.level - d, z, turn(), rng.range(0.6, 1.5), 1]);
      }
    }
    if (hot) continue;
    /** A circle that stays in water at least that deep. */
    const swim = (least: number, r0: number, r1: number, use: (x: number, z: number, r: number) => void): void => {
      for (let tries = 0; tries < 20; tries++) {
        const [x, z] = somewhere();
        const r = rng.range(r0, r1);
        let ok = true;
        for (let k = 0; k < 10 && ok; k++) ok = deep(x + Math.sin(k * 0.628) * r, z + Math.cos(k * 0.628) * r) > least;
        if (ok) return use(x, z, r);
      }
    };
    const shoal = map.theme === 'blossom' ? ['#ff7a3a', '#fff3e6', '#ffb03a'] : ['#ff9a4a', '#6f8a94', '#e8c65a'];
    for (let i = 0; i < 7 * size; i++) swim(0.9, 1.2, 4.5, (x, z, r) => {
      const hue = shoal[i % 3];
      sea.add(x, p.level - rng.range(0.28, 0.5), z, r, rng.range(0.5, 1.1), turn(), rng.range(0.8, 1.4), 0.04, (m) => {
        m.paint(hue, 0.04);
        for (const s of [-1, 1]) for (const y of [-0.13, 0.13]) {
          m.tri(0, 0, 0.5, s * 0.13, 0, 0.1, 0, y, 0.1);
          m.tri(0, 0, -0.35, s * 0.13, 0, 0.1, 0, y, 0.1);
        }
        m.tri(0, 0, -0.3, -0.16, 0.02, -0.62, 0.16, 0.02, -0.62);
        m.tri(0, 0, -0.3, 0, 0.17, -0.62, 0, -0.15, -0.62);
      });
    });
    if (!cold && rng.next() < 0.65) swim(0.5, 2, 6, (x, z, r) => {
      // A duck, and whoever follows her
      const [a, way] = [turn(), rng.next() < 0.5 ? 1 : -1];
      for (let k = 0; k < 5; k++) sea.add(x, p.level, z, r, 0.55 * way, a - way * (k ? (0.55 + k * 0.62) / r : 0), k ? 0.55 : 1.15, 0.035, (m) => {
        const flip = way;
        const down = k ? '#f2cf5a' : map.theme === 'moor' ? '#f6f2ea' : '#8a6a4e';
        m.paint(down, 0.05).rock(0, 0.14, 0, 0.27, 0.22, 0.46, 0, 3 + k, 0.1).tri(0, 0.45, -0.62 * flip, -0.14, 0.2, -0.3 * flip, 0.14, 0.2, -0.3 * flip);
        m.paint(k ? down : '#2f7d5c', 0.04).rock(0, 0.55, 0.36 * flip, 0.15, 0.17, 0.17, 0, 5, 0.1);
        m.paint('#ff9a3a', 0.03).box(0, 0.52, 0.58 * flip, 0.13, 0.05, 0.2);
      });
    });
    if (rng.next() < 0.45) swim(0.45, 2.6, 2.7, (x, z) => sea.add(x, p.level, z, 0, 0, turn(), 1, 0.04, (m, lit) => vessel('rowboat', rng, look, map, m, lit)));
  }
  // Kelp in the bays: it only shows where it reaches the top
  if (!look.lava) for (let i = 0; i < 9000 && spots.kelp.length < 1100; i++) {
    const [x, z] = [rng.range(-480, 480), rng.range(-480, 480)];
    const d = -ground(x, z);
    if (d > 0.7 && d < 3.6 && noise2(x / 24, z / 24, 62) > 0.45) for (let k = 0; k < 3; k++) {
      const [px, pz] = [x + rng.range(-3, 3), z + rng.range(-3, 3)];
      const e = -ground(px, pz);
      if (e > 0.7 && e < 4) spots.kelp.push([px, -e, pz, turn(), rng.range(1, 1.9), e]);
    }
  }

  const [M, Q, S, V, UP] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  const leafy = (bend: number): THREE.Material => sway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: false }), bend);
  const hard = (): THREE.Material => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const shapes = { reeds: [() => reeds(look, cold), leafy(0.045)], kelp: [kelp, leafy(0.09)], seagrass: [() => seagrass(look), leafy(0.2)], pads: [() => (cold ? floes() : lilies(look)), hard()], stones: [() => stones(look), hard()] } as const;
  return (Object.keys(shapes) as (keyof typeof shapes)[]).flatMap((key) => {
    const list = spots[key];
    const [shape, mat] = shapes[key];
    if (list.length === 0) return mat.dispose(), [];
    const g = shape();
    // Lit from above, like grass
    if (key !== 'stones' && key !== 'pads') g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const mesh = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach(([x, y, z, a, k, tall], i) => mesh.setMatrixAt(i, M.compose(V.set(x, y, z), Q.setFromAxisAngle(UP, a), S.set(k, key === 'kelp' ? tall : k, k))));
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return [mesh];
  });
}
