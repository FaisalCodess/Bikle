import { clamp, dcos, dsin, lerp, smooth01 } from '../sim/dmath';
import { Rng, noise2 } from '../sim/rng';
import type { Obstacle, WaterZone, WorldData } from '../sim/world';
import { Kit, type Prop } from './kit';
import { heading, layRoad, radiusAt, STEP } from './road';
import { LANDS, RULES } from './rules';
import { layoutOf, themeOf, type Layout, type MapSpec, type Theme } from './spec';
import { furnish } from './furnish';

export { heading, radiusAt };

export interface Tree { x: number; z: number; scale: number; yaw: number; kind: number }
/** A missing piece of road: take off from the lip at (x, z). */
export interface Gap { x: number; z: number; dx: number; dz: number; at: number; length: number }
/** A stretch of road with something special about it, as road points. */
export interface Stretch { kind: 'bridge' | 'cave' | 'village' | 'gate'; from: number; to: number }
export interface Pond { x: number; z: number; r: number; level: number }

export interface MapData extends WorldData {
  spec: MapSpec;
  theme: Theme;
  layout: Layout;
  road: Float32Array; // x, z pairs, STEP apart
  roadY: Float32Array;
  roadHalf: number;
  /** Per grid point: metres outside the edge of the road or a dirt track (negative inside). */
  edge: Float32Array;
  /** Per grid point: 0..1, paved with stones. */
  paved: Float32Array;
  gaps: Gap[];
  stretches: Stretch[];
  ponds: Pond[];
  trees: Tree[];
  props: Prop[];
  landmark: { x: number; y: number; z: number; kind: number; yaw: number };
  goal: { x: number; z: number; half: number; heading: number };
  /** Metres from start to goal in a straight line, and along the road. */
  direct: number;
  roadLength: number;
}

export const CELLS = 416;
export const CELL = 2.5;
export const HALF = (CELLS * CELL) / 2;
export const SEA = 0;
const BED = -5;
const ROW = CELLS + 1;
const GRADE = 0.3; // steepest the road gets

/** Same spec and attempt, same map, on every computer. Returns null if this attempt has a flaw. */
export function generateMap(spec: MapSpec, attempt = 0): MapData | null {
  const rules = RULES[spec.difficulty];
  const salt = Math.imul('easynormalhardextreme'.indexOf(spec.difficulty) + 1, 0x51ed270b);
  const seed = (spec.seed ^ salt ^ Math.imul(attempt, 0x2545f491)) | 0;
  const rng = new Rng(seed);
  const theme = themeOf(spec.seed);
  const layout = layoutOf(spec.seed);
  const land = LANDS[layout];
  const ns = (rng.next() * 1e6) | 0; // noise seed
  const road = layRoad(rng, rules, land);
  if (!road) return null;
  const n = road.length / 2;
  const goalX = road[(n - 12) * 2];
  const startX = road[12 * 2];

  // --- How far every grid point is from the road, and which bit of road is nearest ---
  const near = new Float32Array(ROW * ROW).fill(1e9);
  const nearS = new Float32Array(ROW * ROW);
  const cellOf = (v: number): number => clamp(Math.round((v + HALF) / CELL), 0, CELLS);
  const reach = layout === 'snake' ? 84 : 58;
  for (let s = 0; s < n - 1; s++) {
    const ax = road[s * 2];
    const az = road[s * 2 + 1];
    const vx = road[s * 2 + 2] - ax;
    const vz = road[s * 2 + 3] - az;
    const vv = vx * vx + vz * vz;
    const x0 = cellOf(Math.min(ax, ax + vx) - reach);
    const x1 = cellOf(Math.max(ax, ax + vx) + reach);
    const z1 = cellOf(Math.max(az, az + vz) + reach);
    for (let j = cellOf(Math.min(az, az + vz) - reach); j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        const px = i * CELL - HALF - ax;
        const pz = j * CELL - HALF - az;
        const t = clamp((px * vx + pz * vz) / vv, 0, 1);
        const dx = px - vx * t;
        const dz = pz - vz * t;
        const d = dx * dx + dz * dz;
        const k = j * ROW + i;
        if (d < near[k]) {
          near[k] = d;
          nearS[k] = s + t;
        }
      }
    }
  }
  for (let k = 0; k < near.length; k++) near[k] = near[k] > 1e8 ? 1e9 : Math.sqrt(near[k]);
  const roadDist = (x: number, z: number): number => near[cellOf(z) * ROW + cellOf(x)];

  // --- The lie of the land ---
  interface Band { z: number; tilt: number; wide: number; high: number; id: number }
  const rivers: Band[] = [];
  const drops: Band[] = [];
  const bandKinds: number[] = [];
  if (land.rivers) for (let i = Math.round(rng.range(rules.rivers[0], rules.rivers[1])); i > 0; i--) bandKinds.push(1);
  for (let i = (land.rivers || layout === 'strait' ? rules.drops : 0) + (layout === 'downhill' ? land.drops : 0); i > 0; i--) bandKinds.push(2);
  for (let i = bandKinds.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [bandKinds[i], bandKinds[j]] = [bandKinds[j], bandKinds[i]];
  }
  bandKinds.forEach((k, i) => {
    const z = lerp(-265, 265, (i + 0.5) / bandKinds.length) + rng.range(-12, 12);
    (k === 1 ? rivers : drops).push({ z, tilt: rng.range(-0.16, 0.16), wide: rng.range(rules.width[0], rules.width[1]), high: rng.range(9, 15), id: i });
  });
  if (layout === 'strait') rivers.push({ z: rng.range(-50, 50), tilt: rng.range(-0.25, 0.25), wide: rng.range(62, 82), high: 0, id: 31 });
  if (layout === 'gorge') rivers.push({ z: rng.range(-70, 70), tilt: (rng.next() < 0.5 ? -1 : 1) * rng.range(0.35, 0.65), wide: rules.width[1] + 4, high: 0, id: 32 });
  const line = (b: Band, x: number): number => b.z + b.tilt * x + (noise2(x / 75, b.id * 9.7, ns + 5) - 0.5) * 34;

  const cx = rng.range(-60, 60);
  const cz = rng.range(-70, 70);
  const lakes: { x: number; z: number; r: number }[] = [];
  if (layout === 'lakes') for (let i = 0; i < 3; i++) lakes.push({ x: lerp(startX, goalX, (i + 0.5) / 3) + rng.range(-60, 60), z: lerp(-230, 230, i / 2) + rng.range(-25, 25), r: rng.range(38, 66) });
  const islets: { x: number; z: number; r: number }[] = [];
  if (layout === 'strait') for (let i = 0; i < 9; i++) islets.push({ x: lerp(-260, 260, i / 8) + rng.range(-14, 14), z: rng.range(-9, 9), r: rng.range(8, 13) });
  const wide = rng.range(0.86, 1.08); // some islands are long and thin, some are round
  const swell = rng.range(-0.35, 0.35);

  const coast = (x: number, z: number): number => {
    if (layout === 'snake') {
      const d = roadDist(x, z);
      return smooth01((34 + noise2(x / 46, z / 46, ns + 3) * 40 - d) / 11);
    }
    const r = Math.sqrt((x / (420 * wide)) * (x / (420 * wide)) + (z / 470) * (z / 470));
    return smooth01((1.02 + (noise2(x / 85, z / 85, ns + 3) - 0.5) * land.ragged + (noise2(x / 32, z / 32, ns + 4) - 0.5) * 0.06 - r) / 0.09);
  };
  const base = (x: number, z: number): number => {
    const a = noise2(x / 165, z / 165, ns);
    let h = 12.5 + (a - 0.5) * land.hills * 1.25 + (noise2(x / 68, z / 68, ns + 1) - 0.5) * land.hills * 0.5 + (noise2(x / 27, z / 27, ns + 2) - 0.5) * 2;
    if (land.ridges > 0) {
      const q = 1 - Math.abs(2 * noise2(x / 115 + 31, z / 115 + 7, ns + 6) - 1);
      h += q * q * q * land.ridges * smooth01((a - 0.3) / 0.35);
    }
    if (layout === 'peak') {
      const d = Math.sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz)) + (noise2(x / 38, z / 38, ns + 7) - 0.5) * 44;
      const t = clamp(1 - d / 215, 0, 1);
      h += 50 * t * t * (1.6 - 0.6 * t);
    } else if (layout === 'gorge') h += 13 + smooth01((noise2(x / 60, z / 60, ns + 9) - 0.52) / 0.1) * 7;
    else if (layout === 'downhill') h += lerp(40, -3, clamp((z + 420) / 780, 0, 1));
    else if (layout === 'dunes') h += 8.5 * dsin((z + swell * x + (noise2(x / 90, z / 90, ns + 9) - 0.5) * 70) * 0.054) + 4;
    // Nothing on dry land sinks below the waves.
    return h < 5 ? 5 - (5 - h) * 0.22 : h;
  };
  /** Long climbs that end in a sheer drop on the goal side. */
  const step = (x: number, z: number): number => {
    let h = 0;
    for (const d of drops) {
      const t = line(d, x) - z;
      if (t > 0 && t < 95) h += d.high * (1 - t / 95) * smooth01((330 - Math.abs(x)) / 60);
    }
    return h;
  };
  /** Everything but the road: hills, coast, rivers and lakes. */
  const natural = (x: number, z: number): number => {
    let h = lerp(BED - 1, base(x, z) + step(x, z), coast(x, z));
    for (const b of rivers) {
      const d = Math.abs(z - line(b, x));
      if (d < b.wide / 2 + 6) h = lerp(h, BED, smooth01((b.wide / 2 + 1.5 - d) / (layout === 'gorge' ? 3 : 5)));
      if (b.id === 31) for (const i of islets) {
        const dz = z - line(b, x) - i.z;
        h = Math.max(h, lerp(BED, 4 + i.r * 0.12, smooth01((i.r - Math.sqrt((x - i.x) * (x - i.x) + dz * dz)) / 6)));
      }
    }
    for (const l of lakes) {
      const d = Math.sqrt((x - l.x) * (x - l.x) + (z - l.z) * (z - l.z)) + (noise2(x / 26, z / 26, ns + 10) - 0.5) * 34;
      if (d < l.r + 10) h = lerp(h, BED, smooth01((l.r - d) / 9 + 0.5));
    }
    return h;
  };

  // --- The road surface: the land, smoothed, never too steep ---
  let ry = new Float32Array(n);
  for (let i = 0; i < n; i++) ry[i] = Math.max(5, base(road[i * 2], road[i * 2 + 1]) + step(road[i * 2], road[i * 2 + 1]) * 0.8);
  const soften = (pass: number, w: number, from = 0, to = n): void => {
    for (; pass > 0; pass--) {
      const next = ry.slice();
      for (let i = Math.max(0, from); i < Math.min(n, to); i++) {
        let sum = 0;
        let c = 0;
        for (let k = -w; k <= w; k++) if (i + k >= 0 && i + k < n) (sum += ry[i + k]), c++;
        next[i] = sum / c;
      }
      ry = next;
    }
  };
  const tame = (): void => {
    for (let i = 1; i < n; i++) ry[i] = Math.min(ry[i], ry[i - 1] + GRADE * STEP);
    for (let i = n - 2; i >= 0; i--) ry[i] = Math.min(ry[i], ry[i + 1] + GRADE * STEP);
  };
  soften(2, 5);
  tame();
  soften(2, 3);

  const stretches: Stretch[] = [];
  const busy = (from: number, to: number, gap = 6): boolean => stretches.some((s) => from < s.to + gap && to > s.from - gap) || gaps.some((g) => from < g.at + 16 + gap && to > g.at - 12 - gap);
  const gaps: Gap[] = [];
  const straight = (from: number, to: number, r: number): boolean => {
    for (let k = from; k <= to; k++) if (radiusAt(road, k) < r) return false;
    return true;
  };
  /** Bring a stretch of road towards one height, easing in and out. */
  const flatten = (from: number, to: number, y: number, ease: number): void => {
    for (let i = Math.max(0, from - ease); i < Math.min(n, to + ease); i++) {
      const w = i < from ? smooth01((i - from + ease) / ease) : i > to ? smooth01((to + ease - i) / ease) : 1;
      ry[i] = lerp(ry[i], y, w);
    }
  };

  // Where the road meets water, a wooden bridge carries it over.
  for (let i = 18; i < n - 28; i++) {
    if (natural(road[i * 2], road[i * 2 + 1]) > 1.2) continue;
    let to = i;
    for (let k = i; k < Math.min(n - 24, to + 5); k++) if (natural(road[k * 2], road[k * 2 + 1]) <= 1.2) to = k;
    if (to - i > 42) return null;
    const a = i - 2;
    const b = to + 2;
    const [ya, yb] = [Math.max(5.5, ry[a]), Math.max(5.5, ry[b])];
    for (let k = a; k <= b; k++) {
      const t = (k - a) / (b - a);
      ry[k] = lerp(ya, yb, t) + 4 * t * (1 - t) * Math.min(1.8, (b - a) * 0.09);
    }
    soften(2, 2, a - 5, b + 5);
    stretches.push({ kind: 'bridge', from: a, to: b });
    i = b + 1;
  }

  // Gaps go where the road runs straight, well away from the ends and each other.
  for (let tries = 0; tries < 700 && gaps.length < rules.gaps; tries++) {
    const i = Math.floor(rng.range(32, n - 42));
    if (busy(i - 14, i + 24, 2) || !straight(i - 9, i + 20, 170)) continue;
    const far = i + Math.ceil(rules.gap / STEP);
    let level = true;
    for (let k = i - 8; k <= far + 12 && level; k++) level = Math.abs(ry[k] - ry[i]) < 6;
    if (!level) continue;
    flatten(i - 7, far + 9, ry[i], 9);
    const dx = road[i * 2 + 2] - road[i * 2 - 2];
    const dz = road[i * 2 + 3] - road[i * 2 - 1];
    const l = Math.sqrt(dx * dx + dz * dz);
    gaps.push({ x: road[i * 2], z: road[i * 2 + 1], dx: dx / l, dz: dz / l, at: i, length: rules.gap });
  }

  // Villages, caves and gates, wherever there is room for them.
  const want: [Stretch['kind'], number, number, number][] = [];
  const caves = layout === 'dunes' ? 1 : 1 + Math.floor(rng.next() * 2);
  const villages = 1 + Math.floor(rng.next() * 2);
  for (let i = 0; i < villages; i++) want.push(['village', Math.floor(rng.range(17, 25)), 75, 7]);
  for (let i = 0; i < caves; i++) want.push(['cave', Math.floor(rng.range(11, 19)), 110, 5]);
  for (let i = 0; i < 2; i++) want.push(['gate', 1, 140, 99]);
  for (const [kind, long, r, tilt] of want) {
    for (let tries = 0; tries < 160; tries++) {
      const from = Math.floor(rng.range(20, n - 34 - long));
      const to = from + long;
      if (busy(from, to, kind === 'gate' ? 3 : 7) || !straight(from - 2, to + 2, r)) continue;
      let level = true;
      let wet = false;
      for (let k = from; k <= to; k += 2) {
        level &&= Math.abs(ry[k] - ry[from]) < tilt;
        const nx = (road[k * 2 + 3] - road[k * 2 - 1]) / (2 * STEP);
        const nz = -(road[k * 2 + 2] - road[k * 2 - 2]) / (2 * STEP);
        for (const s of [-1, 1]) wet ||= natural(road[k * 2] + nx * 24 * s, road[k * 2 + 1] + nz * 24 * s) < 3;
      }
      if (!level || (wet && kind !== 'gate')) continue;
      if (kind === 'village') {
        let sum = 0;
        for (let k = from; k <= to; k++) sum += ry[k] / (long + 1);
        flatten(from, to, sum, 12);
      }
      stretches.push({ kind, from, to });
      break;
    }
  }
  // Rollers on some of the plain straights.
  for (let made = 0, tries = 0; made < 4 && tries < 120; tries++) {
    const from = Math.floor(rng.range(22, n - 60));
    if (busy(from - 2, from + 30, 1) || !straight(from, from + 26, 130)) continue;
    const tall = rng.range(1, 2);
    for (let k = 0; k <= 27; k++) {
      const q = dsin((k / 9) * 3.141592653589793);
      ry[from + k] += q * q * tall;
    }
    made++;
  }

  // --- Mesas: flat tops with cliffs all round and a dirt ramp on the start side ---
  const mesas: { x: number; z: number; r: number; top: number }[] = [];
  for (let tries = 0; tries < 400 && mesas.length < rules.mesas + land.mesas; tries++) {
    const z = rng.range(-290, 290);
    // Most of them sit on the straight line to the goal, where they matter.
    const x = lerp(startX, goalX, (z + 400) / 800) + rng.range(-1, 1) * (mesas.length < 2 ? 40 : 210);
    const r = rng.range(20, 38);
    if (roadDist(x, z) < r + 22 && roadDist(x, z) < 1e8) continue;
    if (coast(x, z) < 1 || mesas.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < (m.r + r + 40) ** 2)) continue;
    if (rivers.some((b) => Math.abs(line(b, x) - z) < r + b.wide / 2 + 62) || drops.some((b) => Math.abs(line(b, x) - z) < r + 30)) continue;
    if (lakes.some((l) => (l.x - x) ** 2 + (l.z - z) ** 2 < (l.r + r + 45) ** 2)) continue;
    // Room for the ramp, clear of the road, and not a cliff already.
    let ok = Math.abs(base(x, z) - base(x, z - r - 46)) < 9;
    for (let k = r; k < r + 60; k += 6) if (roadDist(x, z - k) < 16) ok = false;
    if (ok) mesas.push({ x, z, r, top: base(x, z) + rng.range(8, 13) });
  }

  // --- Put it all together ---
  const heights = new Float32Array(ROW * ROW);
  const edge = new Float32Array(ROW * ROW).fill(99);
  const paved = new Float32Array(ROW * ROW);
  const W = rules.half + 2;
  /** Per road point: extra flat width beside the road, how sharply it meets the land, rock overhead, and 0 where a bridge replaces it. */
  const shelf = new Float32Array(n + 1);
  const ease = new Float32Array(n + 1).fill(17);
  const roof = new Float32Array(n + 1);
  const solid = new Float32Array(n + 1).fill(1);
  for (const s of stretches) {
    for (let i = Math.max(0, s.from - 8); i <= Math.min(n, s.to + 8); i++) {
      const inside = Math.min(i - s.from, s.to - i);
      if (s.kind === 'village') shelf[i] = Math.max(shelf[i], 21 * smooth01((inside + 6) / 7));
      else if (s.kind === 'cave') {
        roof[i] = Math.max(roof[i], smooth01((inside + 1.6) / 2.4));
        ease[i] = Math.min(ease[i], lerp(17, 3, smooth01((inside + 5) / 5)));
      } else if (s.kind === 'bridge') solid[i] = Math.min(solid[i], 1 - smooth01((inside + 0.4) / 1.4));
    }
  }
  const along = (a: Float32Array, s: number): number => {
    const i = Math.min(n - 2, Math.floor(s));
    return lerp(a[i], a[i + 1], s - i);
  };
  for (let j = 0; j < ROW; j++) {
    for (let i = 0; i < ROW; i++) {
      const x = i * CELL - HALF;
      const z = j * CELL - HALF;
      const k = j * ROW + i;
      let h = natural(x, z);
      for (const m of mesas) {
        const dx = x - m.x;
        const dz = z - m.z;
        if (Math.abs(dx) > 70 || Math.abs(dz) > 110) continue;
        const d = Math.sqrt(dx * dx + dz * dz) + (noise2(x / 14, z / 14, ns + 8) - 0.5) * 7;
        const on = smooth01((m.r - d) / 3 + 0.5);
        const up = dz < 0 ? clamp((dz + m.r + 46) / 46, 0, 1) * smooth01((24 - Math.abs(dx)) / 15) : 0;
        h = lerp(h, m.top, Math.max(on, dz > -m.r - 46 ? up : 0));
        if (dz < -m.r + 6) edge[k] = Math.min(edge[k], Math.max(Math.abs(dx) - 5 - noise2(x / 9, z / 9, ns + 8) * 2.5, -m.r - 44 - dz, dz + m.r - 4));
      }
      const d = near[k];
      if (d < reach) {
        const s = nearS[k];
        const y = along(ry, s);
        const cave = along(roof, s);
        if (cave > 0) {
          // A hump of rock for the road to run through
          const hump = y + 14.5 - Math.max(0, d - 16) * 0.34 + (noise2(x / 11, z / 11, ns + 12) - 0.5) * 5;
          h = lerp(h, Math.max(h, hump), cave * smooth01((50 - d) / 22));
        }
        const w = along(solid, s);
        const flat = lerp(y, h, smooth01((d - W - along(shelf, s)) / along(ease, s)));
        h = w >= 1 ? flat : lerp(h, flat, w);
        for (const g of gaps) {
          const a = s - g.at;
          if (a > 0 && a * STEP < g.length && Math.abs((x - g.x) * g.dx + (z - g.z) * g.dz - g.length / 2) < g.length / 2) h = Math.min(h, BED);
        }
        edge[k] = Math.min(edge[k], d - rules.half + (w < 0.5 ? 9 : 0));
        paved[k] = clamp(along(shelf, s) / 21, 0, 1) * smooth01((rules.half + 16 - d) / 9);
      }
      heights[k] = h;
    }
  }
  const at = (x: number, z: number): number => {
    // Bilinear is enough for placing things.
    const gx = clamp((x + HALF) / CELL, 0, CELLS - 0.001);
    const gz = clamp((z + HALF) / CELL, 0, CELLS - 0.001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const k = j * ROW + i;
    return lerp(lerp(heights[k], heights[k + 1], gx - i), lerp(heights[k + ROW], heights[k + ROW + 1], gx - i), gz - j);
  };

  // --- Ponds: little lakes up in the hills, each with its own water level ---
  const ponds: Pond[] = [];
  const pondCount = Math.round(rng.range(land.ponds[0], land.ponds[1]));
  for (let tries = 0; tries < 900 && ponds.length < pondCount; tries++) {
    const x = rng.range(-370, 370);
    const z = rng.range(-400, 400);
    const r = rng.range(11, 23);
    if (roadDist(x, z) < r + rules.half + 9 || coast(x, z) < 1) continue;
    if (ponds.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + r + 30) ** 2) || mesas.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < (m.r + r + 50) ** 2)) continue;
    let lo = 1e9;
    let hi = -1e9;
    for (let a = 0; a < 16; a++) {
      const y = at(x + dcos(a * 0.3927) * (r + 3), z + dsin(a * 0.3927) * (r + 3));
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    if (hi - lo > 5 || lo < 4) continue;
    const level = lo - 0.3;
    for (let j = cellOf(z - r - 9); j <= cellOf(z + r + 9); j++) for (let i = cellOf(x - r - 9); i <= cellOf(x + r + 9); i++) {
      const px = i * CELL - HALF;
      const pz = j * CELL - HALF;
      const d = Math.sqrt((px - x) * (px - x) + (pz - z) * (pz - z)) + (noise2(px / 9, pz / 9, ns + 13) - 0.5) * r * 0.4;
      const k = j * ROW + i;
      if (d < r) heights[k] = Math.min(heights[k], level + 0.35 - 2.6 * smooth01((r - d) / 8));
      else if (d < r + 7) heights[k] = Math.max(heights[k], level + 0.45);
    }
    ponds.push({ x, z, r: r + 5, level });
  }
  const waterAt = (x: number, z: number): number => {
    for (const p of ponds) if ((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < p.r * p.r) return p.level;
    return SEA;
  };

  // --- Surfaces ---
  const surface = new Uint8Array(CELLS * CELLS);
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const k = j * ROW + i;
      const [a, b, c, d] = [heights[k], heights[k + 1], heights[k + ROW], heights[k + ROW + 1]];
      const lo = Math.min(a, b, c, d);
      const road01 = near[k] + near[k + 1] + near[k + ROW] + near[k + ROW + 1] < rules.half * 4;
      let s = road01 || edge[k] + edge[k + 1] + edge[k + ROW] + edge[k + ROW + 1] < 0 ? 1 : 0;
      if (s === 0 && lo < waterAt((i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF) + 1.1) s = 3;
      if (Math.max(a, b, c, d) - lo > 2.4) s = 2;
      surface[j * CELLS + i] = s;
    }
  }

  // Road starts 6 points in, and the goal is 12 from the far end, so both have run-off.
  const dir = (i: number): number => heading(road[i * 2 + 2] - road[i * 2 - 2], road[i * 2 + 3] - road[i * 2 - 1]);
  const gi = n - 13;
  const goal = { x: road[gi * 2], z: road[gi * 2 + 1], half: rules.half + 4, heading: dir(gi) };
  const spawn = { x: road[12], z: road[13], heading: dir(6) };

  const obstacles: Obstacle[] = [];
  const kit = new Kit(obstacles);
  const lx = goal.x + (goal.x > 0 ? -1 : 1) * 62;
  const landmark = { x: lx, y: Math.max(at(lx, goal.z - 5), -1), z: goal.z - 5, kind: Math.floor(rng.next() * 4), yaw: rng.range(-0.5, 0.5) };
  const trees = furnish({ rng, rules, theme, layout, ns, road, ry, gaps, stretches, mesas, ponds, kit, at, roadDist, dir, landmark, solidLand: (x, z) => layout === 'snake' ? roadDist(x, z) < 200 && at(x, z) > 2 : coast(x, z) >= 1 });

  const water: WaterZone[] = [{ minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF, level: SEA }];
  for (const p of ponds) water.push({ minX: p.x - p.r, maxX: p.x + p.r, minZ: p.z - p.r, maxZ: p.z + p.r, level: p.level, round: true });
  return {
    spec, theme, layout, cells: CELLS, cellSize: CELL, heights, surface, edge, paved, obstacles, trees, props: kit.props, road, roadY: ry, roadHalf: rules.half, gaps, stretches, ponds, spawn, goal, water, landmark,
    direct: Math.sqrt((goal.x - spawn.x) ** 2 + (goal.z - spawn.z) ** 2),
    roadLength: (gi - 6) * STEP,
  };
}
