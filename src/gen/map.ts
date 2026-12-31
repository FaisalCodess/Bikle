import { clamp, dcos, dsin, lerp, smooth01 } from '../sim/dmath';
import { Rng, noise2 } from '../sim/rng';
import { NO_ROOF, type Obstacle, type WaterZone, type WorldData } from '../sim/world';
import { Kit, type Prop } from './kit';
import { heading, layRoad, radiusAt, STEP } from './road';
import { LANDS, RULES, type Shore } from './rules';
import { goalsOf, layoutOf, roadless, routeOf, startsOf, themeOf, type Layout, type MapSpec, type Route, type Theme } from './spec';
import { planCuts, type Cut } from './cuts';
import { FIRST, LAST, RUNOFF, planEnds, type Ends } from './ends';
import { furnish } from './furnish';
import { stepStones } from './hops';
import { solidify } from './shape/solidify';

export { heading, radiusAt };

export interface Tree { x: number; z: number; scale: number; yaw: number; kind: number }
/** A missing piece of road: take off from the lip at (x, z). */
export interface Gap {
  x: number; z: number; dx: number; dz: number; at: number; length: number;
  /** No ramp built for it: jump off the edge. */
  plain?: boolean;
  /** Fastest you can take it without sailing over what you are aiming for. */
  pace?: number;
}
/** A stretch of road with something special about it, as road points. */
export interface Stretch { kind: 'bridge' | 'cave' | 'village' | 'gate'; from: number; to: number }
export interface Pond { x: number; z: number; r: number; level: number; fire?: boolean }

export interface MapData extends WorldData {
  /** How many of the obstacles were placed one by one. The rest belong to what is built: see `solidify`. */
  placed: number;
  spec: MapSpec;
  theme: Theme;
  layout: Layout;
  route: Route;
  shore: Shore;
  road: Float32Array; // x, z pairs, STEP apart
  roadY: Float32Array;
  roadHalf: number;
  /** Per grid point: metres outside the edge of the road or a dirt track (negative inside). */
  edge: Float32Array;
  /** Per grid point: 0..1, paved with stones. */
  paved: Float32Array;
  gaps: Gap[];
  stretches: Stretch[];
  /** What was put at either end. */
  ends: Ends;
  /** Ways across that are there to be found. Nothing on the map shows them. */
  cuts: Cut[];
  ponds: Pond[];
  trees: Tree[];
  props: Prop[];
  landmark: { x: number; y: number; z: number; kind: number; yaw: number };
  goal: { x: number; z: number; half: number; high: number; heading: number; y: number };
  /** Metres from start to goal in a straight line, and along the road. */
  direct: number;
  roadLength: number;
}

export const CELLS = 416;
export const CELL = 2.5;
export const HALF = (CELLS * CELL) / 2;
export const SEA = 0;
const BED = -5;
/** How far a cave's mouth is outside its first and last point. */
export const MOUTH = 2.2;
const ROW = CELLS + 1;
const GRADE = 0.3; // steepest the road gets
/** Any number will do, but another one changes every map. */
const SALT = Math.imul(5, 0x51ed270b);

/** Same spec and attempt, same map, on every computer. Returns null if this attempt has a flaw. */
export function generateMap(spec: MapSpec, attempt = 0): MapData | null {
  const rules = RULES;
  const seed = (spec.seed ^ SALT ^ Math.imul(attempt, 0x2545f491)) | 0;
  const rng = new Rng(seed);
  const theme = themeOf(spec.seed);
  const layout = layoutOf(spec.seed);
  const land = LANDS[layout];
  /** Nothing but islands, and no road. */
  const bare = roadless(layout);
  const ns = (rng.next() * 1e6) | 0; // noise seed
  const route = routeOf(spec.seed);
  const shore = land.shores[Math.floor(rng.next() * land.shores.length)];
  const road = layRoad(rng, rules, land, route);
  if (!road) return null;
  const n = road.length / 2;

  // --- How far every grid point is from the road, and which bit of road is nearest ---
  const near = new Float32Array(ROW * ROW).fill(1e9);
  const nearS = new Float32Array(ROW * ROW);
  const far2 = new Float32Array(ROW * ROW).fill(1e9);
  const cellOf = (v: number): number => clamp(Math.round((v + HALF) / CELL), 0, CELLS);
  const reach = 112;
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
        const k = j * ROW + i;
        // No part of this piece can be nearer than its middle, give or take half its length.
        const mx = px - vx * 0.5;
        const mz = pz - vz * 0.5;
        if (mx * mx + mz * mz > far2[k]) continue;
        let t = (px * vx + pz * vz) / vv;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = px - vx * t;
        const dz = pz - vz * t;
        const d = dx * dx + dz * dz;
        if (d < near[k]) {
          far2[k] = (Math.sqrt(d) + STEP * 0.55) * (Math.sqrt(d) + STEP * 0.55);
          near[k] = d;
          nearS[k] = s + t;
        }
      }
    }
  }
  for (let k = 0; k < near.length; k++) near[k] = near[k] > 1e8 ? 1e9 : Math.sqrt(near[k]);
  const roadDist = (x: number, z: number): number => near[cellOf(z) * ROW + cellOf(x)];

  // --- The lie of the land ---
  const W = rules.half + 2;
  const [sx, sz, gx0, gz0] = [road[24], road[25], road[(n - 20) * 2], road[(n - 20) * 2 + 1]];
  let [x0, x1, z0, z1] = [1e9, -1e9, 1e9, -1e9];
  let [cx, cz] = [0, 0];
  for (let i = 0; i < n; i++) {
    const [x, z] = [road[i * 2], road[i * 2 + 1]];
    [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
    cx += x / n;
    cz += z / n;
  }
  const round = route === 'loop' || route === 'horseshoe';
  const winding = route === 'spiral' || route === 'unwind' || route === 'switchback';
  // Straight on from start to goal; a road that comes back to where it began has no such way, so any will do.
  const far0 = Math.sqrt((gx0 - sx) ** 2 + (gz0 - sz) ** 2);
  const any = rng.range(0, 6.283185307179586);
  const [ax, az] = far0 > 380 ? [(gx0 - sx) / far0, (gz0 - sz) / far0] : [dsin(any), dcos(any)];
  const somewhere = (): [number, number] => [rng.range(-430, 430), rng.range(-430, 430)];

  // The island's outline, in metres inland. The road always gets a strip of land to itself.
  const [ox, oz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const rx = Math.min(470, (x1 - x0) / 2 + rng.range(40, 120));
  const rz = Math.min(470, (z1 - z0) / 2 + rng.range(40, 120));
  const blobs: { x: number; z: number; r: number }[] = [];
  if (shore === 'shards') {
    for (let i = 0; i < 9; i++) {
      const k = Math.floor(rng.range(10, n - 10));
      blobs.push({ x: road[k * 2] + rng.range(-70, 70), z: road[k * 2 + 1] + rng.range(-70, 70), r: rng.range(60, 125) });
    }
    for (let i = 0; i < 6; i++) {
      const [x, z] = somewhere();
      blobs.push({ x, z, r: rng.range(24, 62) });
    }
  } else if (shore === 'slim' || shore === 'lagoon') {
    for (let i = 0; i < (shore === 'lagoon' ? 11 : 5); i++) {
      const [x, z] = somewhere();
      if (roadDist(x, z) > 70) blobs.push({ x, z, r: rng.range(12, 34) });
    }
  }
  /** Bites the sea has taken out of the coast. */
  const bays: { ax: number; az: number; bx: number; bz: number; r: number }[] = [];
  if (round) {
    // Between start and goal, or there would be no reason to go round.
    const [mx, mz] = [(sx + gx0) / 2, (sz + gz0) / 2];
    const k = layout === 'volcano' || layout === 'peak' ? 0.35 : route === 'loop' ? rng.range(0.7, 1.1) : rng.range(0.9, 1.5);
    bays.push({ ax: mx + (mx - cx) * 1.5, az: mz + (mz - cz) * 1.5, bx: mx + (cx - mx) * k, bz: mz + (cz - mz) * k, r: clamp(far0 / 2 - 48, 34, 88) });
  }
  if (shore === 'bite') {
    let best = 0;
    let bite: [number, number] = [0, 0];
    for (let i = 0; i < 40; i++) {
      const a = rng.range(0, 6.283185307179586);
      const p: [number, number] = [ox + dsin(a) * rx * 0.72, oz + dcos(a) * rz * 0.72];
      const d = Math.min(200, roadDist(p[0], p[1]) + rng.range(0, 60));
      if (d > best) (best = d), (bite = p);
    }
    if (best > 80) bays.push({ ax: bite[0], az: bite[1], bx: bite[0] + (bite[0] - ox) * 0.9, bz: bite[1] + (bite[1] - oz) * 0.9, r: Math.min(130, best * 0.72) });
  }
  /** The sea always wins before the edge of the map, along a coast as crooked as any other. */
  const border = (x: number, z: number): number => {
    const [a, b] = [Math.abs(x) / 500, Math.abs(z) / 500];
    return 500 * (1 - Math.sqrt(Math.sqrt(a * a * a * a * a * a + b * b * b * b * b * b) * Math.max(a, b, 0.01))) - noise2(x / 52, z / 52, ns + 29) * 44 + 8;
  };
  const strip = shore === 'lagoon' ? 52 : shore === 'slim' ? 34 : 38;
  const inland = (x: number, z: number, d: number): number => {
    let e = -1e9;
    if (shore === 'oval' || shore === 'star' || shore === 'bite') {
      const [px, pz] = [(x - ox) / rx, (z - oz) / rz];
      const r = Math.sqrt(px * px + pz * pz) + 1e-6;
      // Capes and coves: the coast is nearer or further depending on which way you look.
      const lobe = shore === 'star' ? 0.62 + 0.62 * noise2((px / r) * 1.7 + 9, (pz / r) * 1.7 + 9, ns + 15) : 0.94 + 0.16 * noise2((px / r) * 1.2 + 9, (pz / r) * 1.2 + 9, ns + 15);
      e = (lobe - r) * Math.min(rx, rz);
    }
    for (const b of blobs) e = Math.max(e, b.r - Math.sqrt((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z)));
    e += (noise2(x / 85, z / 85, ns + 3) - 0.5) * land.ragged * 330 + (noise2(x / 32, z / 32, ns + 4) - 0.5) * 24;
    for (const b of bays) {
      const [vx, vz] = [b.bx - b.ax, b.bz - b.az];
      const t = clamp(((x - b.ax) * vx + (z - b.az) * vz) / (vx * vx + vz * vz + 1e-6), 0, 1);
      const [dx, dz] = [x - b.ax - vx * t, z - b.az - vz * t];
      e = Math.min(e, Math.sqrt(dx * dx + dz * dz) - b.r * (0.75 + 0.5 * noise2(x / 60, z / 60, ns + 16)));
    }
    return Math.min(Math.max(e, strip + noise2(x / 46, z / 46, ns + 17) * 38 - d), Math.max(border(x, z), 34 - d));
  };
  /** 0 out at sea, 1 on dry land. Some shores are beaches, some are cliffs. */
  const coast = (x: number, z: number): number => {
    const beach = lerp(9, 42, smooth01((noise2(x / 130, z / 130, ns + 18) - 0.32) / 0.3));
    return smooth01(inland(x, z, roadDist(x, z)) / beach);
  };

  /** Rivers and channels: long wobbly lines of water. `nx, nz` points across. */
  interface Band { nx: number; nz: number; off: number; bend: number; wide: number; high: number; id: number }
  const rivers: Band[] = [];
  const drops: Band[] = [];
  const band = (turn: number, off: number, bend: number, wide: number, high: number, id: number): Band => {
    const [c, s] = [dcos(turn), dsin(turn)];
    const [nx, nz] = [ax * c + az * s, az * c - ax * s];
    return { nx, nz, off: off + cx * nx + cz * nz, bend, wide, high, id };
  };
  const bandKinds: number[] = [];
  if (land.rivers) for (let i = Math.round(rng.range(rules.rivers[0], rules.rivers[1])); i > 0; i--) bandKinds.push(1);
  if (!winding && !round) for (let i = (land.rivers || layout === 'strait' ? rules.drops : 0) + (layout === 'downhill' ? land.drops : 0); i > 0; i--) bandKinds.push(2);
  for (let i = bandKinds.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [bandKinds[i], bandKinds[j]] = [bandKinds[j], bandKinds[i]];
  }
  bandKinds.forEach((k, i) => {
    const off = lerp(-250, 250, (i + 0.5) / bandKinds.length) + rng.range(-20, 20);
    if (k === 1) rivers.push(band(rng.range(-0.5, 0.5), off, 90, rng.range(rules.width[0], rules.width[1]), 0, i));
    else drops.push(band(rng.range(-0.2, 0.2), off, 34, 0, rng.range(9, 15), i));
  });
  if (layout === 'strait') rivers.push(band(rng.range(-0.4, 0.4), rng.range(-50, 50), 60, rng.range(62, 82), 0, 31));
  if (layout === 'gorge') rivers.push(band((rng.next() < 0.5 ? -1 : 1) * rng.range(0.3, 0.8), rng.range(-70, 70), 110, rules.width[1] + 4, 0, 32));
  if (layout === 'archipelago') {
    const count = 3 + Math.floor(rng.next() * 2);
    const first = rng.range(-0.6, 0.6);
    for (let i = 0; i < count; i++) rivers.push(band(first + (i % 2) * rng.range(1.1, 1.9), lerp(-230, 230, (i + 0.5) / count) + rng.range(-30, 30), 80, rng.range(34, 58), 0, 40 + i));
  }
  const line = (b: Band, x: number, z: number): number => {
    const l = x * b.nz - z * b.nx;
    return b.off + (noise2(l / 75 + 40, b.id * 9.7, ns + 5) - 0.5) * 34 + (b.bend > 34 ? (noise2(l / 170 + 40, b.id * 5.3, ns + 19) - 0.5) * b.bend : 0) - x * b.nx - z * b.nz;
  };

  // The middle of things: where a mountain would stand.
  const end = route === 'spiral' ? n - 8 : 8;
  const [hx, hz] = route === 'spiral' || route === 'unwind' ? [road[end * 2], road[end * 2 + 1]] : [cx + rng.range(-30, 30), cz + rng.range(-30, 30)];
  const [rim, crater] = [rng.range(34, 44), rng.range(46, 60)];
  if (layout === 'volcano' && roadDist(hx, hz) < rim + 26) return null;

  const lakes: { x: number; z: number; r: number }[] = [];
  if (layout === 'lakes') {
    for (let tries = 0; tries < 300 && lakes.length < 4; tries++) {
      const [x, z] = somewhere();
      const d = Math.min(roadDist(x, z), 96);
      const r = Math.min(d - W - 6, rng.range(38, 72));
      if (r > 26 && inland(x, z, d) > r * 0.7 && !lakes.some((l) => (l.x - x) ** 2 + (l.z - z) ** 2 < (l.r + r + 24) ** 2)) lakes.push({ x, z, r });
    }
  }
  const islets: { l: number; o: number; r: number }[] = [];
  if (layout === 'strait') for (let i = 0; i < 9; i++) islets.push({ l: lerp(-280, 280, i / 8) + rng.range(-14, 14), o: rng.range(-9, 9), r: rng.range(8, 13) });

  // Mountains, pillars and sea stacks: things the road goes round.
  const crags: { x: number; z: number; r: number; high: number }[] = [];
  const cragCount = Math.round(rng.range(land.crags[0], land.crags[1]));
  for (let tries = 0; tries < 400 && crags.length < cragCount; tries++) {
    const [x, z] = somewhere();
    const r = rng.range(48, 112);
    const d = Math.min(reach, roadDist(x, z));
    if (d < r * 0.42 + W || inland(x, z, d) < r * 0.45 || crags.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < ((c.r + r) * 0.7) ** 2)) continue;
    crags.push({ x, z, r, high: rng.range(land.high[0], land.high[1]) * (0.55 + r / 170) });
  }
  const pillars: { x: number; z: number; r: number; top: number }[] = [];
  const pillarCount = bare ? 0 : layout === 'spires' ? 46 : rng.next() < 0.4 ? Math.floor(rng.range(4, 11)) : 0;
  for (let tries = 0; tries < 900 && pillars.length < pillarCount; tries++) {
    const [x, z] = somewhere();
    const r = rng.range(7, 19);
    const d = roadDist(x, z);
    if (d < r + W + 9 || inland(x, z, d) < 6 || pillars.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + r + 13) ** 2)) continue;
    pillars.push({ x, z, r, top: rng.range(16, 34) + r * 1.1 });
  }
  const stackCount = bare ? 0 : Math.floor(rng.range(7, 20));
  for (let tries = 0, made = 0; tries < 500 && made < stackCount; tries++) {
    // Out in the water, where the cliffs used to be.
    const [x, z] = [rng.range(-490, 490), rng.range(-490, 490)];
    const d = roadDist(x, z);
    const e = inland(x, z, d);
    if (e > -14 || e < -95 || d < 60) continue;
    pillars.push({ x, z, r: rng.range(4, 12), top: rng.range(8, 30) + 5 });
    made++;
  }
  // The great wall: one long range from coast to coast. The road finds its gaps.
  const wall = layout === 'ridge' ? band(rng.range(-0.3, 0.3), rng.range(-60, 60), 120, rng.range(30, 40), rng.range(36, 52), 50) : null;

  // Winding roads climb all the way, so there is a cliff between every stretch and the one above it.
  const climb = !winding ? 0 : shore === 'slim' || shore === 'lagoon' ? 9 : route === 'switchback' ? rng.range(36, 48) : rng.range(27, 36);
  const base = (x: number, z: number, k: number): number => {
    const a = noise2(x / 165, z / 165, ns);
    let h = 12.5 + (a - 0.5) * land.hills * 1.25 + (noise2(x / 68, z / 68, ns + 1) - 0.5) * land.hills * 0.5 + (noise2(x / 27, z / 27, ns + 2) - 0.5) * 2;
    if (land.ridges > 0) {
      const q = 1 - Math.abs(2 * noise2(x / 115 + 31, z / 115 + 7, ns + 6) - 1);
      h += q * q * q * land.ridges * smooth01((a - 0.3) / 0.35);
    }
    if (layout === 'peak' || layout === 'volcano') {
      const d = Math.sqrt((x - hx) * (x - hx) + (z - hz) * (z - hz)) + (noise2(x / 38, z / 38, ns + 7) - 0.5) * (layout === 'peak' ? 44 : 20);
      const t = clamp(1 - d / (layout === 'peak' ? 230 : 210), 0, 1);
      h += layout === 'peak' ? (winding ? 34 : 64) * t * t * (1.6 - 0.6 * t) : crater * t * (0.45 + 0.75 * t);
      // The hole in the middle
      if (layout === 'volcano') h -= smooth01((rim - d) / 14) * 26;
    } else if (layout === 'gorge') h += 13 + smooth01((noise2(x / 60, z / 60, ns + 9) - 0.52) / 0.1) * 7;
    else if (layout === 'downhill') h += winding ? 0 : round ? 34 * smooth01(1 - nearS[k] / n) * smooth01((reach - near[k]) / 40) : lerp(42, -3, clamp(((x - sx) * ax + (z - sz) * az) / Math.max(far0, 380), 0, 1));
    else if (layout === 'dunes') h += 8.5 * dsin((x * ax + z * az + (noise2(x / 90, z / 90, ns + 9) - 0.5) * 70) * 0.054) + 4;
    else if (layout === 'atoll') h = h * 0.8 + 1;
    else if (layout === 'terraces') {
      // Flat shelves with a cliff between each and the next.
      const q = Math.max(0, h + 3) / 9.5;
      h = (Math.floor(q) + smooth01((q - Math.floor(q) - 0.82) / 0.18)) * 9.5 + 3 + (noise2(x / 40, z / 40, ns + 9) - 0.5) * 1.5;
    }
    if (climb > 0 && near[k] < reach) h = lerp(h, h * 0.45 + 5 + (nearS[k] / n) * climb, smooth01((reach - near[k]) / 26));
    // Nothing on dry land sinks below the waves.
    return h < 5 ? 5 - (5 - h) * 0.22 : h;
  };
  /** Long climbs that end in a sheer drop on the goal side. */
  const step = (x: number, z: number): number => {
    let h = 0;
    for (const d of drops) {
      const t = line(d, x, z);
      if (t > 0 && t < 95) h += d.high * (1 - t / 95) * smooth01((330 - Math.abs(x * d.nz - z * d.nx)) / 60);
    }
    return h;
  };
  /** What rises beside the road but never on it. */
  const wild = (x: number, z: number, d: number): number => {
    const away = smooth01((d - W - 9) / 38);
    if (away === 0) return 0;
    const q = 1 - Math.abs(2 * noise2(x / 58 + 11, z / 58 + 17, ns + 20) - 1);
    let h = q * q * (shore === 'lagoon' || layout === 'dunes' ? 3 : 9);
    for (const c of crags) {
      const [dx, dz] = [x - c.x, z - c.z];
      if (Math.abs(dx) > c.r * 1.3 || Math.abs(dz) > c.r * 1.3) continue;
      const t = clamp(1 - (Math.sqrt(dx * dx + dz * dz) + (noise2(x / 30, z / 30, ns + 21) - 0.5) * c.r * 0.6) / c.r, 0, 1);
      const rough = 1 - Math.abs(2 * noise2(x / 24 + 3, z / 24, ns + 22) - 1);
      h = Math.max(h, c.high * t * (0.62 + 0.55 * t) * (0.74 + 0.46 * rough));
    }
    if (wall) {
      const l = x * wall.nz - z * wall.nx;
      const t = clamp(1 - Math.abs(line(wall, x, z)) / wall.wide, 0, 1);
      h = Math.max(h, wall.high * smooth01(t * 1.5) * (0.6 + 0.62 * noise2(l / 34, 4.4, ns + 23)) + t * noise2(x / 13, z / 13, ns + 24) * 6);
    }
    return h * away;
  };

  /** Everything but the road, on the grid: hills, coast, rivers and lakes. */
  const raw = new Float32Array(ROW * ROW);
  for (let j = 0; j < ROW; j++) {
    for (let i = 0; i < ROW; i++) {
      const x = i * CELL - HALF;
      const z = j * CELL - HALF;
      const k = j * ROW + i;
      const c = coast(x, z);
      let h = c > 0 ? lerp(BED - 1, base(x, z, k) + step(x, z) + wild(x, z, near[k]), c) : BED - 1;
      // Never through the start or the goal
      const ends = near[k] < 58 && (nearS[k] < FIRST + 1 || nearS[k] > n - LAST - 2);
      if (!ends) for (const b of rivers) {
        const d = Math.abs(line(b, x, z));
        if (d < b.wide / 2 + 6) h = lerp(h, BED, smooth01((b.wide / 2 + 1.5 - d) / (layout === 'gorge' ? 3 : 5)));
        if (b.id === 31) {
          const l = x * b.nz - z * b.nx;
          for (const s of islets) h = Math.max(h, lerp(BED, 4 + s.r * 0.12, smooth01((s.r - Math.sqrt((l - s.l) * (l - s.l) + (line(b, x, z) - s.o) * (line(b, x, z) - s.o))) / 6)));
        }
      }
      for (const l of lakes) {
        const d = Math.sqrt((x - l.x) * (x - l.x) + (z - l.z) * (z - l.z)) + (noise2(x / 26, z / 26, ns + 10) - 0.5) * 24;
        if (d < l.r + 10) h = lerp(h, BED, smooth01((l.r - d) / 9 + 0.5));
      }
      raw[k] = bare ? BED - 1 : h;
    }
  }
  for (const p of pillars) {
    const r = p.r + 8;
    for (let j = cellOf(p.z - r); j <= cellOf(p.z + r); j++) for (let i = cellOf(p.x - r); i <= cellOf(p.x + r); i++) {
      const x = i * CELL - HALF;
      const z = j * CELL - HALF;
      const d = Math.sqrt((x - p.x) * (x - p.x) + (z - p.z) * (z - p.z)) + (noise2(x / 8, z / 8, ns + 25) - 0.5) * p.r * 0.55;
      const on = smooth01((p.r - d) / (2.5 + p.r * 0.22) + 0.4);
      if (on > 0) raw[j * ROW + i] += (p.top + (noise2(x / 6, z / 6, ns + 26) - 0.5) * 5) * on * (0.8 + 0.2 * smooth01(1 - d / p.r));
    }
  }
  const sample = (a: Float32Array, x: number, z: number): number => {
    const gx = clamp((x + HALF) / CELL, 0, CELLS - 0.001);
    const gz = clamp((z + HALF) / CELL, 0, CELLS - 0.001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const k = j * ROW + i;
    return lerp(lerp(a[k], a[k + 1], gx - i), lerp(a[k + ROW], a[k + ROW + 1], gx - i), gz - j);
  };
  const natural = (x: number, z: number): number => sample(raw, x, z);

  // --- The road surface: the land, smoothed, never too steep ---
  let ry = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [x, z] = [road[i * 2], road[i * 2 + 1]];
    ry[i] = Math.max(5, base(x, z, cellOf(z) * ROW + cellOf(x)) + step(x, z) * 0.8);
  }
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

  /** Changes the lie of the land round a place. */
  const shape = (x: number, z: number, r: number, to: (x: number, z: number, h: number) => number): void => {
    for (let j = cellOf(z - r); j <= cellOf(z + r); j++) for (let i = cellOf(x - r); i <= cellOf(x + r); i++) {
      const k = j * ROW + i;
      raw[k] = to(i * CELL - HALF, j * CELL - HALF, raw[k]);
    }
  };
  const stretches: Stretch[] = [];
  const chain = bare ? stepStones({ rng, rules, road, ry, ns, tall: layout === 'pillars', roadDist, shape }) : null;
  if (bare && !chain) return null;
  for (let i = 3; i < n - 3; i++) if (!bare && (i < FIRST + 1 || i > n - LAST - 2) && natural(road[i * 2], road[i * 2 + 1]) <= 1.6) return null;
  const ends = planEnds({ rng, rules, road, ry, ns, starts: startsOf(spec.seed), goals: goalsOf(spec.seed), shape });
  // Every day has a start and a goal of its own in mind. Look for land that suits both before settling for others.
  if (attempt < 5 && (ends.start !== startsOf(spec.seed)[0] || ends.goal !== goalsOf(spec.seed)[0])) return null;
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
  for (let i = FIRST + 2; i < n - LAST - 4 && !bare; i++) {
    if (natural(road[i * 2], road[i * 2 + 1]) > 1.2) continue;
    let to = i;
    for (let k = i; k < Math.min(n - LAST - 3, to + 9); k++) if (natural(road[k * 2], road[k * 2 + 1]) <= 1.2) to = k;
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
  for (let tries = 0; tries < 700 && gaps.length < rules.gaps && !bare; tries++) {
    const i = Math.floor(rng.range(FIRST + 14, n - LAST - 26));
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
  if (bare) want.length = 0;
  for (const [kind, long, r, tilt] of want) {
    for (let tries = 0; tries < 160; tries++) {
      const from = Math.floor(rng.range(FIRST + 10, n - LAST - 14 - long));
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
  for (let made = 0, tries = 0; made < 4 && tries < 120 && !bare; tries++) {
    const from = Math.floor(rng.range(FIRST + 2, n - LAST - 34));
    if (busy(from - 2, from + 30, 1) || !straight(from, from + 26, 130)) continue;
    const tall = rng.range(1, 2);
    for (let k = 0; k <= 27; k++) {
      const q = dsin((k / 9) * 3.141592653589793);
      ry[from + k] += q * q * tall;
    }
    made++;
  }

  stretches.push(...ends.caves);
  gaps.push(...(chain?.jumps ?? []), ...ends.jumps);

  // --- Shortcuts, before anything else takes the room ---
  const joins = (i: number): boolean => i >= ends.free[0] && i <= ends.free[1] && !stretches.some((s) => i > s.from - 10 && i < s.to + 10) && !gaps.some((g) => i > g.at - 16 && i < g.at + 22);
  const dig = (x: number, z: number, dx: number, dz: number, long: number, wide: number): void => {
    const r = Math.max(long, wide) + 10;
    for (let j = cellOf(z - r); j <= cellOf(z + r); j++) for (let i = cellOf(x - r); i <= cellOf(x + r); i++) {
      const [px, pz] = [i * CELL - HALF, j * CELL - HALF];
      const f = Math.abs((px - x) * dx + (pz - z) * dz);
      const a = Math.abs((px - x) * dz - (pz - z) * dx) / wide;
      // As wide as it was measured where you cross, closing in towards both ends
      const reach = (long / 2) * (a < 0.3 ? 1 : Math.sqrt(Math.max(0, 1 - ((a - 0.3) / 0.7) ** 2))) + (a < 0.3 ? 0 : (noise2(px / 11, pz / 11, ns + 28) - 0.5) * 7);
      const k = j * ROW + i;
      if (a < 1.05) raw[k] = lerp(raw[k], Math.min(raw[k], BED), smooth01((reach - f) / 3 + 0.5));
    }
  };
  const cuts = bare ? [] : planCuts({ rng, rules, road, ry, natural, roadDist, dig, taste: Math.floor(rng.next() * 12), most: round ? 0.44 : 0.34, open: joins }, 4 + Math.floor(rng.next() * 3));
  /** Per grid point: distance to the nearest shortcut, where along it, and which. */
  const near2 = new Float32Array(ROW * ROW).fill(1e9);
  const nearK = new Float32Array(ROW * ROW);
  const nearC = new Uint8Array(ROW * ROW);
  cuts.forEach((c, id) => {
    const m = c.path.length / 2;
    for (let s = 0; s < m - 1; s++) {
      const [px, pz] = [c.path[s * 2], c.path[s * 2 + 1]];
      const [vx, vz] = [c.path[s * 2 + 2] - px, c.path[s * 2 + 3] - pz];
      const vv = vx * vx + vz * vz;
      const i1 = cellOf(Math.max(px, px + vx) + 28);
      const j1 = cellOf(Math.max(pz, pz + vz) + 28);
      for (let j = cellOf(Math.min(pz, pz + vz) - 28); j <= j1; j++) for (let i = cellOf(Math.min(px, px + vx) - 28); i <= i1; i++) {
        const [qx, qz] = [i * CELL - HALF - px, j * CELL - HALF - pz];
        const t = clamp((qx * vx + qz * vz) / vv, 0, 1);
        const d = Math.sqrt((qx - vx * t) ** 2 + (qz - vz * t) ** 2);
        const k = j * ROW + i;
        if (d < near2[k]) (near2[k] = d), (nearK[k] = s + t), (nearC[k] = id);
      }
    }
  });
  const cutDist = (x: number, z: number): number => near2[cellOf(z) * ROW + cellOf(x)];

  // Nothing in nature stands in a row. Every islet on the way is a lump of its own shape, lying to one side or the other,
  // and the water all around is strewn with more of them, specks and big ones alike.
  for (const c of cuts) {
    if (c.pads.length === 0) continue;
    const soft = c.kind === 'isles' ? 5 : 3;
    const lump = (x: number, z: number, r: number, top: number): void => {
      shape(x, z, r + 9, (px, pz, h) => {
        const d = Math.sqrt((px - x) ** 2 + (pz - z) ** 2) + (noise2(px / 9, pz / 9, ns + 33) - 0.5) * r * 0.7;
        return Math.max(h, lerp(BED, top + (noise2(px / 11, pz / 11, ns + 34) - 0.5) * 2, smooth01((r - d) / soft + 0.4)));
      });
    };
    /** Metres to the nearest place you have to fly over. */
    const toGap = (x: number, z: number): number => {
      let best = 1e18;
      for (let k = c.core[0]; k <= c.core[1]; k++) if (c.solid[k] < 1) best = Math.min(best, (c.path[k * 2] - x) ** 2 + (c.path[k * 2 + 1] - z) ** 2);
      return Math.sqrt(best);
    };
    for (const [from, to, top] of c.pads) {
      for (let tries = 0, made = 0, most = 1 + Math.floor(rng.next() * 3); tries < 14 && made < most; tries++) {
        const k = Math.floor(rng.range(from, to + 1));
        const r = rng.range(5, 13);
        const [a, off] = [rng.range(0, 6.283185307179586), rng.range(3, 15)];
        const [x, z] = [c.path[k * 2] + dsin(a) * off, c.path[k * 2 + 1] + dcos(a) * off];
        if (toGap(x, z) < r + 2 || roadDist(x, z) < r + 20) continue;
        lump(x, z, r, top + rng.range(-1, 0.4));
        made++;
      }
    }
    if (c.pit) continue;
    const [k0, k1] = c.core;
    const lumps: [number, number, number][] = [];
    for (let tries = 0, most = 10 + (k1 - k0) * 0.6; tries < 420 && lumps.length < most; tries++) {
      const k = Math.floor(rng.range(k0, k1 + 1));
      const [a, u] = [rng.range(0, 6.283185307179586), rng.next()];
      const off = 6 + 120 * Math.sqrt(rng.next());
      const [x, z] = [c.path[k * 2] + dsin(a) * off, c.path[k * 2 + 1] + dcos(a) * off];
      const r = 3.6 + 17 * u * u * u;
      if (natural(x, z) > -2 || roadDist(x, z) < r + 22 || toGap(x, z) < r + 5) continue;
      // Some lie in each other's lap, most keep their distance
      const lap = rng.next() < 0.25;
      if (!lap && lumps.some((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < (q[2] + r + 7) ** 2)) continue;
      lump(x, z, r, c.kind === 'isles' ? rng.range(1.6, 3.2) + r * 0.08 : Math.max(2, c.y[k] + rng.range(-7, 0.5) + r * 0.08));
      lumps.push([x, z, r]);
    }
  }

  // --- Mesas: flat tops with cliffs all round and a dirt ramp on one side ---
  const mesas: { x: number; z: number; r: number; top: number; dx: number; dz: number }[] = [];
  for (let tries = 0; tries < 500 && mesas.length < rules.mesas + land.mesas; tries++) {
    // Between two stretches of road, facing the way you would cross.
    const i = Math.floor(rng.range(14, n - 60));
    const j = Math.min(n - 14, i + Math.floor(rng.range(36, 130)));
    const l = Math.sqrt((road[j * 2] - road[i * 2]) ** 2 + (road[j * 2 + 1] - road[i * 2 + 1]) ** 2);
    if (l < 110) continue;
    const [dx, dz] = [(road[j * 2] - road[i * 2]) / l, (road[j * 2 + 1] - road[i * 2 + 1]) / l];
    const x = (road[i * 2] + road[j * 2]) / 2 + rng.range(-50, 50);
    const z = (road[i * 2 + 1] + road[j * 2 + 1]) / 2 + rng.range(-50, 50);
    const r = rng.range(20, 38);
    if (roadDist(x, z) < r + 22 || cutDist(x, z) < 27 || mesas.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < (m.r + r + 40) ** 2)) continue;
    let [lo, hi] = [1e9, -1e9];
    let ok = true;
    for (let a = 0; a < 12; a++) {
      const [px, pz] = [x + dsin(a * 0.5236) * (r + 7), z + dcos(a * 0.5236) * (r + 7)];
      const y = natural(px, pz);
      [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
      ok &&= cutDist(px, pz) > 12;
    }
    if (!ok || lo < 3.5 || hi - lo > 11) continue;
    // Room for the ramp, clear of the road.
    for (let k = r; k < r + 60; k += 6) if (roadDist(x - dx * k, z - dz * k) < 16 || cutDist(x - dx * k, z - dz * k) < 14 || Math.abs(natural(x - dx * k, z - dz * k) - natural(x, z)) > 9) ok = false;
    if (ok) mesas.push({ x, z, r, dx, dz, top: natural(x, z) + rng.range(8, 13) });
  }

  // --- Put it all together ---
  const heights = new Float32Array(ROW * ROW);
  const edge = new Float32Array(ROW * ROW).fill(99);
  const paved = new Float32Array(ROW * ROW);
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
        roof[i] = Math.max(roof[i], smooth01((inside + 3.2) / 2.4));
        ease[i] = Math.min(ease[i], lerp(17, 3, smooth01((inside + 5) / 5)));
      } else if (s.kind === 'bridge') solid[i] = Math.min(solid[i], 1 - smooth01((inside + 0.4) / 1.4));
    }
  }
  const mark = (a: Float32Array, list: [number, number, number][], pick: (x: number, y: number) => number): void => {
    for (const [from, to, v] of list) for (let i = Math.max(0, from); i <= Math.min(n, to); i++) a[i] = pick(a[i], v);
  };
  if (chain) for (let i = FIRST - 3; i < n - LAST + 8; i++) {
    solid[i] = chain.solid[i];
    shelf[i] = chain.shelf[i];
    ease[i] = layout === 'pillars' ? 2.6 : 5;
  }
  mark(shelf, ends.shelf, (a, b) => (b < 0 ? b : Math.max(a, b)));
  mark(ease, ends.steep, Math.min);
  for (const [from, to] of ends.air) for (let i = from; i <= Math.min(n, to); i++) solid[i] = 0;
  const stone = new Float32Array(n + 1);
  for (const [from, to] of ends.paved) for (let i = from; i <= Math.min(n, to); i++) stone[i] = 1;
  // What lies over a cave: the hill as it was before the road was cut through it.
  const top = new Float32Array(ROW * ROW).fill(NO_ROOF);
  const over = new Uint8Array(ROW * ROW);
  const mouths: number[] = [];
  const caveOf = (list: Float32Array, from: number, to: number): number => {
    for (const [k, way] of [[from, 1], [to, -1]]) {
      const [dx, dz] = [list[k * 2 + 2] - list[k * 2 - 2], list[k * 2 + 3] - list[k * 2 - 1]];
      const l = Math.sqrt(dx * dx + dz * dz) * way;
      mouths.push(list[k * 2] - (dx / l) * MOUTH, list[k * 2 + 1] - (dz / l) * MOUTH, dx / l, dz / l);
    }
    return mouths.length / 8;
  };
  const caves1 = stretches.filter((s) => s.kind === 'cave').map((s) => ({ ...s, id: caveOf(road, s.from, s.to) }));
  const caves2 = cuts.map((c) => (c.roof ? caveOf(c.path, c.roof[0], c.roof[1]) : 0));
  const along = (a: Float32Array, s: number): number => {
    const i = Math.min(n - 2, Math.floor(s));
    return lerp(a[i], a[i + 1], s - i);
  };
  for (let j = 0; j < ROW; j++) {
    for (let i = 0; i < ROW; i++) {
      const x = i * CELL - HALF;
      const z = j * CELL - HALF;
      const k = j * ROW + i;
      let h = raw[k];
      for (const m of mesas) {
        // `a` across the ramp, `f` along it towards the top.
        const a = (x - m.x) * m.dz - (z - m.z) * m.dx;
        const f = (x - m.x) * m.dx + (z - m.z) * m.dz;
        if (Math.abs(a) > 110 || Math.abs(f) > 110) continue;
        const d = Math.sqrt(a * a + f * f) + (noise2(x / 14, z / 14, ns + 8) - 0.5) * 7;
        const on = smooth01((m.r - d) / 3 + 0.5);
        const up = f < 0 ? clamp((f + m.r + 46) / 46, 0, 1) * smooth01((24 - Math.abs(a)) / 15) : 0;
        h = lerp(h, m.top, Math.max(on, f > -m.r - 46 ? up : 0));
        if (f < -m.r + 6) edge[k] = Math.min(edge[k], Math.max(Math.abs(a) - 5 - noise2(x / 9, z / 9, ns + 8) * 2.5, -m.r - 44 - f, f + m.r - 4));
      }
      if (near[k] < 50) {
        const cave = along(roof, nearS[k]);
        // A hump of rock for the road to run through
        if (cave > 0) h = lerp(h, Math.max(h, along(ry, nearS[k]) + 14.5 - Math.max(0, near[k] - 16) * 0.34 + (noise2(x / 11, z / 11, ns + 12) - 0.5) * 5), cave * smooth01((50 - near[k]) / 22));
      }
      if (near2[k] < 28) {
        // A shortcut: cut into whatever is higher, banked up over whatever is lower.
        const c = cuts[nearC[k]];
        const s = nearK[k];
        const i0 = Math.min(c.y.length - 2, Math.floor(s));
        const y = c.kind === 'leap' && c.y[i0] - c.y[i0 + 1] > 4 ? c.y[i0] : lerp(c.y[i0], c.y[i0 + 1], s - i0);
        const w = lerp(c.solid[i0], c.solid[i0 + 1], s - i0);
        if (c.roof && s > c.roof[0] - 1.7 && s < c.roof[1] + 1.7) (top[k] = near2[k] < c.half + 5 ? Math.max(h, y + 10.9) : h), (over[k] = caves2[nearC[k]]);
        const wide = lerp(c.wide[i0], c.wide[i0 + 1], s - i0) + 0.9 + noise2(x / 13, z / 13, ns + 30) * 1.8;
        const off = near2[k] - wide;
        const made = s > c.core[0] && s < c.core[1];
        const flat = lerp(y, h, smooth01(off / (h > y ? Math.min(19, 3.2 + (h - y) * 0.16) : made && c.kind === 'stacks' ? 2.8 : made && c.kind === 'isles' ? 5 : Math.min(19, 5 + (y - h) * 0.7))));
        // Even where there is nothing to ride on, no lump may stick up in the way.
        h = lerp(h, flat, w >= 1 || h > flat ? 1 : smooth01(w));
      }
      const d = near[k];
      if (d < reach) {
        const s = nearS[k];
        const y = along(ry, s);
        const w = along(solid, s);
        const cave = caves1.find((c) => s > c.from - 1.7 && s < c.to + 1.7);
        if (cave && d < W + along(shelf, s) + 14) (top[k] = d < rules.half + 5 ? Math.max(h, y + 10.9) : h), (over[k] = cave.id);
        const flat = lerp(y, h, smooth01((d - W - along(shelf, s)) / along(ease, s)));
        h = w >= 1 || h > flat ? flat : lerp(h, flat, w);
        for (const g of gaps) {
          if (g.plain) continue;
          const a = s - g.at;
          if (a > 0 && a * STEP < g.length && Math.abs((x - g.x) * g.dx + (z - g.z) * g.dz - g.length / 2) < g.length / 2) h = Math.min(h, BED);
        }
        if (!bare) edge[k] = Math.min(edge[k], d - rules.half + (w < 0.5 ? 9 : 0));
        const inEnds = s < FIRST || s > n - LAST;
        paved[k] = inEnds ? along(stone, s) * smooth01((rules.half + along(shelf, s) + 3 - d) / 3) : clamp(along(shelf, s) / 21, 0, 1) * smooth01((rules.half + 16 - d) / 9);
      }
      heights[k] = h;
    }
  }
  const at = (x: number, z: number): number => sample(heights, x, z);
  const roofed = new Uint8Array(CELLS * CELLS);
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const k = j * ROW + i;
    const four = [k, k + 1, k + ROW, k + ROW + 1];
    if (over[k] && four.every((q) => over[q] === over[k]) && four.some((q) => top[q] > heights[q] + 0.05)) roofed[j * CELLS + i] = over[k];
  }
  /** Room beside anything you ride on, as if shortcuts were roads. */
  const clearOf = (x: number, z: number): number => Math.min(roadDist(x, z), cutDist(x, z) + rules.half - rules.trail);

  // --- Ponds: little lakes up in the hills, each with its own water level ---
  const ponds: Pond[] = [];
  if (layout === 'volcano') {
    // Fire, or a round blue lake, at the bottom of the crater
    let lo = 1e9;
    for (let a = 0; a < 16; a++) lo = Math.min(lo, at(hx + dcos(a * 0.3927) * (rim + 2), hz + dsin(a * 0.3927) * (rim + 2)));
    ponds.push({ x: hx, z: hz, r: rim, level: Math.min(lo - 3, at(hx, hz) + 6) });
  }
  if (ends.fire) ponds.push(ends.fire);
  const pondCount = Math.round(rng.range(land.ponds[0], land.ponds[1]));
  for (let tries = 0; tries < 900 && ponds.length < pondCount; tries++) {
    const x = rng.range(-370, 370);
    const z = rng.range(-400, 400);
    const r = rng.range(11, 23);
    if (clearOf(x, z) < r + rules.half + 9 || coast(x, z) < 1) continue;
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
      const a = heights[k];
      const b = heights[k + 1];
      const c = heights[k + ROW];
      const d = heights[k + ROW + 1];
      const lo = Math.min(a, b, c, d);
      const road01 = !bare && near[k] + near[k + 1] + near[k + ROW] + near[k + ROW + 1] < rules.half * 4;
      let s = road01 || edge[k] + edge[k + 1] + edge[k + ROW] + edge[k + ROW + 1] < 0 ? 1 : 0;
      if (s === 0 && lo < waterAt((i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF) + 1.1) s = 3;
      if (Math.max(a, b, c, d) - lo > 2.4) s = 2;
      surface[j * CELLS + i] = s;
    }
  }

  // Road starts 6 points in, and the goal is some way from the far end, so both have run-off.
  const dir = (i: number): number => heading(road[i * 2 + 2] - road[i * 2 - 2], road[i * 2 + 3] - road[i * 2 - 1]);
  const gi = n - RUNOFF;
  // The arch is as grand as there is room for.
  const [half, high] = ends.goal === 'gate' ? [rules.half + 4.8, 17] : ends.goal === 'cave' ? [rules.half + 1.6, 7.9] : ends.goal === 'ship' ? [8, 9.6] : [rules.half + 1.8, 10.7];
  const goal = { x: road[gi * 2], z: road[gi * 2 + 1], half, high, heading: dir(gi), y: ends.decks.find((d) => d.from <= gi && d.to >= gi)?.y[0] ?? ry[gi] };
  const spawn = { x: road[12], z: road[13], heading: dir(6), y: ry[6] };

  const obstacles: Obstacle[] = [];
  const kit = new Kit(obstacles);
  // Beside the goal, on whichever side has more room.
  let [lx, lz, room] = [goal.x, goal.z, -1];
  for (let a = 0; a < 16; a++) for (const r of [50, 62, 76]) {
    const [px, pz] = [goal.x + dsin(a * 0.3927) * r, goal.z + dcos(a * 0.3927) * r];
    const d = Math.min(48, clearOf(px, pz)) + (at(px, pz) > 2 ? 8 : 0) - Math.abs(at(px, pz) - at(goal.x, goal.z)) * 0.4;
    if (d > room) (room = d), (lx = px), (lz = pz);
  }
  const landmark = { x: lx, y: Math.max(at(lx, lz), -1), z: lz, kind: Math.floor(rng.next() * 4), yaw: rng.range(-0.5, 0.5) };
  const trees = furnish({ rng, rules, theme, layout, bare, ends, ns, road, ry, gaps, stretches, cuts, mesas, ponds, kit, at, roofAt: (x, z) => sample(top, x, z), roadDist: clearOf, dir, landmark, solidLand: (x, z) => (bare ? at(x, z) > 2.4 : coast(x, z) >= 1) });

  const water: WaterZone[] = [{ minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF, level: SEA }];
  for (const p of ponds) water.push({ minX: p.x - p.r, maxX: p.x + p.r, minZ: p.z - p.r, maxZ: p.z + p.r, level: p.level, round: true });
  const map: MapData = {
    spec, theme, layout, route, shore, cells: CELLS, cellSize: CELL, heights, roof: { top, cell: roofed, mouths: Float32Array.from(mouths) }, surface, edge, paved, obstacles, placed: obstacles.length, trees, props: kit.props, road, roadY: ry, roadHalf: rules.half, gaps, stretches, ends, cuts, ponds, spawn, goal, water, landmark,
    direct: Math.sqrt((goal.x - spawn.x) ** 2 + (goal.z - spawn.z) ** 2),
    roadLength: (gi - 6) * STEP,
  };
  solidify(map, obstacles);
  return map;
}
