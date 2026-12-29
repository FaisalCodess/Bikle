import { dcos, dsin, lerp } from '../sim/dmath';
import { noise2, type Rng } from '../sim/rng';
import { besidePath, type Cut } from './cuts';
import { FIRST, LAST, dressEnds, type Ends } from './ends';
import type { Kit, PropKind } from './kit';
import { HALF, type Gap, type Pond, type Stretch, type Tree } from './map';
import { heading, radiusAt, STEP } from './road';
import type { Rules } from './rules';
import { placeSets } from './sets';
import type { Layout, Theme } from './spec';

/** 0 oak, 1 poplar, 2 hawthorn, 3 pine, 4 cactus, 5 dead tree, 6 palm, 7 cherry, 8 birch, 9 bush. */
const TREES: Record<Theme, number[]> = { meadow: [1, 2, 0, 8], copper: [0, 0, 2, 8], desert: [4, 4, 6, 5], frost: [3, 3, 3, 5], ember: [5, 5, 3], blossom: [7, 7, 7, 1], jungle: [6, 6, 0, 6], moor: [8, 3, 5, 2] };
export const BUSH = 9;

export interface Site {
  rng: Rng; rules: Rules; theme: Theme; layout: Layout; ns: number;
  /** No road: nothing gets built along it either. */
  bare: boolean;
  ends: Ends;
  road: Float32Array; ry: Float32Array;
  gaps: Gap[]; stretches: Stretch[]; cuts: Cut[]; ponds: Pond[];
  mesas: { x: number; z: number; r: number; dx: number; dz: number }[];
  kit: Kit;
  at(x: number, z: number): number;
  /** Height of the land over a cave. */
  roofAt(x: number, z: number): number;
  /** Metres to the nearest road or shortcut. */
  roadDist(x: number, z: number): number;
  dir(i: number): number;
  solidLand(x: number, z: number): boolean;
  landmark: { x: number; z: number };
}

/** Everything that stands on the land: ramps, bridges, buildings, rocks, trees. */
export function furnish(site: Site): Tree[] {
  const { rng, rules, theme, layout, bare, ends, ns, road, ry, gaps, stretches, cuts, mesas, ponds, kit, at, roadDist, dir } = site;
  const { obstacles } = kit;
  const n = road.length / 2;
  const half = rules.half;
  const clear = new Taken();
  clear.push([site.landmark.x, site.landmark.z, 26]);
  const free = (x: number, z: number, r: number): boolean => clear.free(x, z, r);
  /** Not every island is as crowded, or as wooded, as the next. */
  const [people, woods, stones] = [rng.range(0.5, 1.5), rng.range(0.6, 1.4), rng.range(0.6, 1.5)];
  for (const p of ponds) clear.push([p.x, p.z, p.r - 1]);
  const spread = (x: number, z: number, r: number): [number, number] => {
    // Lowest and highest ground round a circle
    let lo = at(x, z);
    let hi = lo;
    for (const [a, b] of RING) {
      const y = at(x + a * r, z + b * r);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return [lo, hi];
  };
  const flatAt = (x: number, z: number, r: number, by = r * 0.5): boolean => {
    const [lo, hi] = spread(x, z, r);
    return hi - lo < by;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng.next() * list.length)];
  /** A place beside the road: `i` along it, `lat` metres to one side. */
  const beside = (i: number, lat: number): { x: number; z: number; yaw: number } => {
    const yaw = dir(i);
    return { x: road[i * 2] + dcos(yaw) * lat, z: road[i * 2 + 1] - dsin(yaw) * lat, yaw };
  };
  const inside = (kind: Stretch['kind'], i: number, by = 0): boolean => stretches.some((s) => s.kind === kind && i >= s.from - by && i <= s.to + by);

  /** The rock over one point of a cave, from the vault to just under the grass. */
  const ceiling = (p: { x: number; z: number; yaw: number }, y: number, wide: number): void => {
    let top = 1e9;
    for (const a of [-1, -0.5, 0, 0.5, 1]) for (const f of [-1, 0, 1]) {
      const h = site.roofAt(p.x + dcos(p.yaw) * a * wide + dsin(p.yaw) * f * 2, p.z - dsin(p.yaw) * a * wide + dcos(p.yaw) * f * 2);
      if (h > y) top = Math.min(top, h);
    }
    kit.solid('wall', p, 0, 0, y + 9.6, Math.max(y + 10.4, Math.min(top, y + 40) - 0.25), wide, 2.3);
  };

  /** A wooden deck whose far edge is at (x, z), pointing along (dx, dz). */
  const kicker = (x: number, z: number, dx: number, dz: number, wide: number, len: number, rise: number, y: number, look: string): void => {
    const slope = rise / len;
    // Small-angle atan, the same everywhere.
    const pitch = -slope * (1 - (slope * slope) / 3);
    obstacles.push({ kind: 'deck', x: x - (dx * len) / 2, z: z - (dz * len) / 2, y: y + rise / 2 - 0.3, hx: wide, hy: 0.3, hz: (len / 2) * Math.sqrt(1 + slope * slope), yaw: heading(dx, dz), pitch, breakable: false, look });
  };

  // --- Broken bridges in the road ---
  for (const g of gaps) {
    if (g.plain) continue;
    kicker(g.x - g.dx * 1.5, g.z - g.dz * 1.5, g.dx, g.dz, half, 13, 2.2, at(g.x - g.dx * 14, g.z - g.dz * 14), 'ramp');
    for (let k = -40; k < g.length + 70; k += 12) clear.push([g.x + g.dx * k, g.z + g.dz * k, 9]);
    kit.add({ kind: 'wreck', x: g.x, z: g.z, y: ry[g.at], yaw: heading(g.dx, g.dz), w: half * 2, h: 0, d: g.length, seed: rng.next() });
  }

  // --- Bridges that still stand ---
  for (const s of stretches) {
    if (s.kind !== 'bridge') continue;
    for (let i = s.from; i < s.to; i++) {
      const dx = road[i * 2 + 2] - road[i * 2];
      const dz = road[i * 2 + 3] - road[i * 2 + 1];
      const l = Math.sqrt(dx * dx + dz * dz);
      const slope = (ry[i + 1] - ry[i]) / l;
      const x = road[i * 2] + dx / 2;
      const z = road[i * 2 + 1] + dz / 2;
      const y = (ry[i] + ry[i + 1]) / 2;
      const yaw = heading(dx / l, dz / l);
      obstacles.push({ kind: 'deck', x, z, y: y - 0.22, hx: half + 0.9, hy: 0.28, hz: l / 2 + 0.12, yaw, pitch: -slope * (1 - (slope * slope) / 3), breakable: false, look: 'bridge' });
      if (i > s.from && i < s.to - 1) for (const a of [-1, 1]) kit.solid('wall', { x, z, yaw }, a * (half + 1), 0, y, y + 0.95, 0.15, l / 2, 'none');
      kit.add({ kind: 'trestle', x, z, y, yaw, w: half * 2 + 1.8, h: slope, d: l, seed: i });
    }
    for (let i = s.from - 3; i <= s.to + 3; i++) clear.push([road[i * 2], road[i * 2 + 1], half + 3]);
  }

  // --- The start and the goal ---
  dressEnds(ends, road, ry, rules, kit, at, rng, (x, z, r) => clear.push([x, z, r]));

  // --- Shortcuts: what carries you over. Nothing points at them ---
  for (const c of cuts) {
    const m = c.path.length / 2;
    const px = (k: number): [number, number] => [c.path[k * 2], c.path[k * 2 + 1]];
    for (const { from, to, look } of c.planks) {
      const wide = look === 'log' ? LOG : c.wide[from];
      for (let k = from; k < to; k++) {
        const [[x0, z0], [x1, z1]] = [px(k), px(k + 1)];
        const l = Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0));
        const slope = (c.y[k + 1] - c.y[k]) / l;
        const [x, z, y, yaw] = [(x0 + x1) / 2, (z0 + z1) / 2, (c.y[k] + c.y[k + 1]) / 2, heading((x1 - x0) / l, (z1 - z0) / l)];
        obstacles.push({ kind: 'deck', x, z, y: y - 0.3, hx: wide, hy: 0.3, hz: l / 2 + 0.14, yaw, pitch: -slope * (1 - (slope * slope) / 3), breakable: false, look: 'none' });
        kit.add({ kind: look === 'log' ? 'trunk' : 'slab', x, z, y, yaw, w: wide * 2, h: slope, d: l, seed: look === 'log' ? (k === from ? 1 : k === to - 1 ? 2 : 0) : rng.next() + (k === from ? 1 : k === to - 1 ? 2 : 0) });
      }
    }
    if (c.roof) {
      const [a, b] = c.roof;
      for (let k = a; k <= b; k++) (ceiling(besidePath(c.path, k, 0), c.y[k], c.half + 6), clear.push([...px(k), c.half + 17]));
      kit.add({ kind: 'cave', ...besidePath(c.path, a, 0), y: c.y[a], w: c.half * 2, h: 9.6, d: 0, seed: rng.next(), span: [a, b], way: { road: c.path, roadY: c.y, roadHalf: c.half } });
    }
    for (let k = 0; k < m; k += 2) clear.push([...px(k), c.half + 1.5]);
  }

  // --- Ramps out in the open: anywhere a river, inlet or lake can be cleared in one jump, in any direction ---
  /** Does a jump off a ramp with its lip at (x, z, lip), towards (dx, dz), come down on open ground at speed v? */
  const lands = (x: number, z: number, dx: number, dz: number, lip: number, v: number): boolean => {
    const up = Math.sqrt(2 * 18 * 3.6 + 0.2 * v * (0.2 * v));
    const top = up / 18;
    const y0 = (d: number): number => at(x + dx * d, z + dz * d);
    for (let d = 4; d < 90; d += 2) {
      const t = d / v;
      const y = lip + (t < top ? up * t - 9 * t * t : (up * top) / 2 - 11 * (t - top) * (t - top));
      const g = y0(d);
      if (y > g + 0.3) continue;
      // Not in water, not into the face of a cliff, and with room to roll out.
      for (let k = 0; k <= 24; k += 4) {
        const [px, pz] = [x + dx * (d + k), z + dz * (d + k)];
        if (y0(d + k) < 1.5 || Math.abs(y0(d + k + 4) - y0(d + k)) > 2.6 || (roadDist(px, pz) < half + 9 && inside('cave', nearest(road, px, pz), 3))) return false;
      }
      return g - y0(d - 3) < 1.3 && y0(d - 3) > 1;
    }
    return false;
  };
  for (let made = 0, tries = 0; made < rules.ramps && tries < 1600 && !bare; tries++) {
    // From somewhere near one stretch of road towards a later one.
    const i = Math.floor(rng.range(14, n - 50));
    const j = Math.min(n - 14, i + Math.floor(rng.range(26, 150)));
    let [dx, dz] = [road[j * 2] - road[i * 2], road[j * 2 + 1] - road[i * 2 + 1]];
    const l = Math.sqrt(dx * dx + dz * dz);
    if (l < 80) continue;
    [dx, dz] = [dx / l, dz / l];
    const off = rng.range(-1, 1) * (tries % 3 === 0 ? 40 : 110);
    const start = rng.range(0, l * 0.7);
    const [ox, oz] = [road[i * 2] + dx * start + dz * off, road[i * 2 + 1] + dz * start - dx * off];
    const y0 = (d: number): number => at(ox + dx * d, oz + dz * d);
    // Ride that way until the ground runs out.
    let near = 0;
    while (near < 70 && y0(near) > 0.8) near += 2.5;
    if (near === 0 || near >= 70) continue;
    let far = near;
    while (far < near + 46 && y0(far) < 1) far += 2.5;
    if (far - near < 9 || far >= near + 46) continue;
    const lip = near - 6;
    const [x, z] = [ox + dx * lip, oz + dz * lip];
    if (Math.abs(x) > 440 || Math.abs(z) > 440) continue;
    const y = y0(lip - 15);
    if (roadDist(x, z) < 24 || roadDist(x - dx * 18, z - dz * 18) < 20 || roadDist(ox + dx * (far + 12), oz + dz * (far + 12)) < 11 || !free(x, z, 20) || !free(ox + dx * (far + 14), oz + dz * (far + 14), 6)) continue;
    if (y0(lip - 1) > y + 1.2 || y0(lip) < 1.4 || y0(lip - 26) < 2 || y0(lip - 38) < 2 || Math.abs(y0(lip - 38) - y) > 6) continue;
    let rough = false;
    for (let k = 12; k <= 36; k += 4) rough ||= Math.abs(y0(lip - k) - y0(lip - k - 4)) > 1.7;
    if (rough || !lands(x, z, dx, dz, y + 3, 33) || !lands(x, z, dx, dz, y + 3, 29)) continue;
    kicker(x, z, dx, dz, 5, 14, 3, y, 'ramp');
    kit.add({ kind: 'wreck', x: x + dx * 1.5, z: z + dz * 1.5, y: y + 1.5, yaw: heading(dx, dz), w: 10, h: 0, d: far - lip - 1, seed: rng.next() });
    for (let k = -50; k < far - lip + 40; k += 11) clear.push([x + dx * k, z + dz * k, 8]);
    made++;
  }
  for (const m of mesas) for (let k = 0; k < 60; k += 10) clear.push([m.x - m.dx * (m.r + k), m.z - m.dz * (m.r + k), 9]);

  // --- Caves: a roof of rock over the road ---
  for (const s of stretches) {
    if (s.kind !== 'cave') continue;
    for (let i = s.from; i <= s.to; i++) {
      const p = beside(i, 0);
      ceiling(p, ry[i], half + 6);
      clear.push([p.x, p.z, half + 12]);
    }
    kit.add({ kind: 'cave', ...beside(s.from, 0), y: ry[s.from], w: half * 2, h: 9.6, d: 0, seed: rng.next(), span: [s.from, s.to] });
  }

  const put = (kind: PropKind, x: number, z: number, yaw: number, w: number, h: number, d: number, keep = Math.max(w, d) / 2 + 1): void => {
    kit.add({ kind, x, z, y: spread(x, z, Math.max(w, d) * 0.45)[0], yaw, w, h, d, seed: rng.next() });
    clear.push([x, z, keep]);
  };
  /** Things that fly apart when you hit them. */
  const loose = (kind: 'crate' | 'barrel' | 'bale' | 'sign', x: number, z: number, yaw: number, up = 0): void => {
    const [hx, hy, hz] = LOOSE[kind];
    obstacles.push({ kind, x, z, y: at(x, z) + hy + up, hx, hy, hz, yaw, pitch: 0, breakable: true });
  };

  // --- Villages along the road ---
  const lit = theme === 'ember' ? 'column' : 'lamp';
  for (const s of stretches) {
    if (s.kind !== 'village') continue;
    for (const side of [-1, 1]) {
      let i = s.from + 1;
      while (i < s.to - 1) {
        const w = rng.range(6, 9.5);
        const d = rng.range(5.5, 8);
        const tall = rng.range(3.4, 6.2);
        const mid = Math.min(s.to, i + Math.round(w / 2 / STEP));
        const p = beside(mid, side * (half + 4.2 + d / 2 + rng.range(0, 2)));
        const k = rng.next();
        // Doors face the road.
        const face = p.yaw + side * -1.5707963267948966;
        if (k < 0.72) put('house', p.x, p.z, face, w, tall, d);
        else if (k < 0.82) put('hut', p.x, p.z, face, 6, 3.2, 6);
        else if (k < 0.92) put('stall', p.x, p.z, face, 4.6, 2.6, 2.4);
        else {
          put('well', p.x, p.z, face, 2.4, 3, 2.4);
          loose('barrel', p.x + 2.4, p.z, 0);
        }
        if (rng.next() < 0.55) {
          const q = beside(mid, side * (half + 21 + rng.range(-1, 2)));
          if (free(q.x, q.z, 4) && flatAt(q.x, q.z, 4, 4)) put('house', q.x, q.z, face + rng.range(-0.3, 0.3), rng.range(6, 9), rng.range(3.4, 5), rng.range(5.5, 7));
        }
        i += Math.ceil((w + rng.range(2.5, 6)) / STEP);
      }
      for (let k = s.from; k <= s.to; k += 4) {
        const p = beside(k, side * (half + 1.7));
        put(lit, p.x, p.z, p.yaw, 0.3, lit === 'lamp' ? 4.2 : 3, 0.3, 1.5);
      }
    }
    // A tower keeps watch over one end.
    const p = beside(s.to + 3, (rng.next() < 0.5 ? -1 : 1) * (half + 10));
    if (free(p.x, p.z, 4) && flatAt(p.x, p.z, 4, 6)) put(theme === 'meadow' || theme === 'jungle' ? 'windmill' : 'tower', p.x, p.z, p.yaw + 3.1416, 6.5, rng.range(13, 17), 6.5);
    for (let k = 0; k < 6; k++) {
      const q = beside(Math.floor(rng.range(s.from, s.to)), (rng.next() < 0.5 ? -1 : 1) * rng.range(half - 1.6, half + 2.6));
      loose(pick(['crate', 'barrel', 'bale'] as const), q.x, q.z, rng.range(0, 3));
    }
    for (let k = s.from; k <= s.to; k += 2) clear.push([road[k * 2], road[k * 2 + 1], half + 13]);
  }

  // --- Gates over the road ---
  for (const s of stretches) {
    if (s.kind !== 'gate') continue;
    const p = beside(s.from, 0);
    kit.add({ kind: rng.next() < 0.5 ? 'arch' : 'rockarch', x: p.x, z: p.z, y: ry[s.from], yaw: p.yaw, w: half * 2 + 3, h: 9.5, d: 3, seed: rng.next() });
    clear.push([p.x, p.z, half + 8]);
  }

  // --- The paddock round the start line ---
  if (ends.start === 'gate') for (const side of [-1, 1]) {
    for (let i = 1; i < 20; i += 1) {
      const p = beside(i, side * (half + 1.6));
      if (i > 9 && i % 2 === 0 && at(p.x, p.z) > 2) loose('bale', p.x, p.z, p.yaw + 1.5708);
    }
    for (const [i, lat, kind] of [[3, 8, 'stall'], [6, 9, 'house'], [10, 8.5, 'stall'], [13, 12, 'hut'], [17, 10, 'house']] as const) {
      if (kind === 'stall' && rng.next() < 0.6) {
        const q = beside(i, side * (half + 6.5));
        if (at(q.x, q.z) > 2 && free(q.x, q.z, 5) && flatAt(q.x, q.z, 5, 3)) put('stand', q.x, q.z, q.yaw + side * -1.5708, 11, 3.4, 4.6, 6);
        continue;
      }
      const p = beside(i, side * (half + lat + rng.range(0, 3)));
      if (at(p.x, p.z) < 2 || !free(p.x, p.z, 3) || !flatAt(p.x, p.z, 3.5, 3)) continue;
      const face = p.yaw + side * -1.5708;
      if (kind === 'stall') put(kind, p.x, p.z, face, 4.6, 2.6, 2.4);
      else if (kind === 'hut') put(kind, p.x, p.z, face, 5.6, 3.1, 6);
      else put(kind, p.x, p.z, face, rng.range(6, 8.5), rng.range(3.4, 5), rng.range(5.5, 7));
    }
  }

  // --- And a crowd at the goal ---
  if (ends.goal === 'gate') for (const side of [-1, 1]) {
    const p = beside(n - 17, side * (half + 8.5));
    if (at(p.x, p.z) > 2 && free(p.x, p.z, 5) && flatAt(p.x, p.z, 5, 3)) put('stand', p.x, p.z, p.yaw + side * -1.5708, 12, 3.8, 5, 6.5);
  }

  // --- Homes, stalls and ruins by the road between the villages ---
  for (let i = 26; i < n - 18 && !bare; i += Math.floor(rng.range(5, 12) / people)) {
    if (inside('cave', i, 6) || inside('bridge', i, 5) || inside('village', i, 3)) continue;
    const side = rng.next() < 0.5 ? -1 : 1;
    const p = beside(i, side * (half + rng.range(8, 13)));
    if (at(p.x, p.z) < 2.5 || roadDist(p.x, p.z) < half + 6 || !free(p.x, p.z, 4) || !flatAt(p.x, p.z, 4, 3.4)) continue;
    const face = p.yaw + side * -1.5708;
    const k = rng.next();
    if (k < 0.4) put('house', p.x, p.z, face, rng.range(5.5, 8.5), rng.range(3, 5), rng.range(5, 7));
    else if (k < 0.62) put('hut', p.x, p.z, face, rng.range(4.8, 6.2), rng.range(2.8, 3.4), 6);
    else if (k < 0.74) put('stall', p.x, p.z, face, 4.6, 2.6, 2.4);
    else if (k < 0.84) put('cart', p.x, p.z, p.yaw + rng.range(-0.5, 0.5), 1.8, 1.3, 3.4);
    else if (k < 0.93) put('ruin', p.x, p.z, p.yaw, rng.range(3, 5.4), rng.range(1.4, 3.4), 0.9, 2.5);
    else put('lookout', p.x, p.z, face, 3.6, rng.range(8, 11), 3.6);
    if (k < 0.74) for (let q = 0; q < 2; q++) loose(pick(['crate', 'barrel', 'bale'] as const), p.x + dsin(face) * 5 + rng.range(-3, 3), p.z + dcos(face) * 5 + rng.range(-3, 3), rng.range(0, 3));
  }

  const open = (x: number, z: number, r: number): boolean => at(x, z) > 2 && roadDist(x, z) > half + 5 + r && free(x, z, r) && site.solidLand(x, z);
  /** Somewhere out in the country, `span` metres of level ground. */
  const spot = (r: number, by: number, high = false): { x: number; z: number } | null => {
    let best: { x: number; z: number; y: number } | null = null;
    for (let tries = 0, found = 0; tries < 220 && found < (high ? 9 : 1); tries++) {
      // Within sight of the road, mostly.
      const i = Math.floor(rng.range(14, n - 14));
      const a = rng.range(0, 6.283185307179586);
      const l = rng.range(half + 8 + r, 210);
      const [x, z] = [road[i * 2] + dsin(a) * l, road[i * 2 + 1] + dcos(a) * l];
      if (Math.abs(x) > 460 || Math.abs(z) > 460 || !open(x, z, r) || !flatAt(x, z, r, by)) continue;
      found++;
      const y = at(x, z);
      if (!best || y > best.y) best = { x, z, y };
    }
    return best;
  };

  // --- The big things ---
  const trees: Tree[] = [];
  const plant = (x: number, z: number, scale: number, kind: number): void => {
    trees.push({ x, z, scale, yaw: rng.range(0, 6.28), kind });
    obstacles.push({ kind: 'tree', x, z, y: at(x, z) + 2.2 * scale, hx: 0.3 * scale, hy: 2.2 * scale, hz: 0.3 * scale, yaw: 0, pitch: 0, breakable: false });
    clear.push([x, z, 1.2]);
  };
  placeSets({ rng, theme, kit, trees, at, put, loose, spot, open, keep: (x, z, r) => clear.push([x, z, r]), tree: plant });

  // --- Balloons over it all ---
  if (rng.next() < 0.65) for (let k = 0; k < 5; k++) {
    const i = Math.floor(rng.range(20, n - 10));
    const [x, z] = [road[i * 2] + rng.range(-150, 150), road[i * 2 + 1] + rng.range(-150, 150)];
    kit.add({ kind: 'balloon', x, z, y: Math.max(8, at(x, z)) + rng.range(34, 80), yaw: rng.range(0, 6.28), w: rng.range(9, 13), h: 15, d: 0, seed: rng.next() });
  }

  // --- Hamlets: a few huts round a fire ---
  for (let k = 0; k < Math.round(3 * people); k++) {
    const c = spot(15, 5);
    if (!c) continue;
    const count = 3 + Math.floor(rng.next() * 3);
    const turn = rng.range(0, 6.28);
    kit.add({ kind: 'fire', x: c.x, z: c.z, y: at(c.x, c.z), yaw: 0, w: 2, h: 1, d: 2, seed: rng.next() });
    for (let i = 0; i < count; i++) {
      const a = turn + (i / count) * 5;
      const x = c.x + dsin(a) * 11.5;
      const z = c.z + dcos(a) * 11.5;
      if (rng.next() < 0.6) put('hut', x, z, a + 3.1416, rng.range(4.6, 6.4), rng.range(2.6, 3.4), 6);
      else put('house', x, z, a + 3.1416, rng.range(5, 7), rng.range(2.8, 3.8), rng.range(4.5, 6));
    }
    put('cart', c.x + dsin(turn + 5.6) * 9, c.z + dcos(turn + 5.6) * 9, turn, 1.8, 1.3, 3.4);
    for (let i = 0; i < 3; i++) loose(pick(['crate', 'barrel', 'bale'] as const), c.x + rng.range(-6, 6), c.z + rng.range(-6, 6), rng.range(0, 3));
    clear.push([c.x, c.z, 16]);
  }

  // --- Towers on the hilltops, ruins, standing stones ---
  const tall: PropKind[] = theme === 'desert' ? ['tower', 'pump', 'lookout'] : theme === 'frost' || theme === 'ember' ? ['tower', 'lookout'] : theme === 'jungle' ? ['lookout', 'tower', 'lookout'] : ['tower', 'windmill', 'lookout', 'windmill'];
  for (let k = 0; k < 6; k++) {
    const c = spot(5, 3.2, true);
    if (!c) continue;
    const kind = tall[k % tall.length];
    const yaw = rng.range(-0.8, 0.8) + 3.1416;
    if (kind === 'lookout') put(kind, c.x, c.z, yaw, 3.6, rng.range(8, 12), 3.6);
    else if (kind === 'pump') put(kind, c.x, c.z, yaw, 4.4, rng.range(9, 12), 4.4);
    else put(kind, c.x, c.z, yaw, rng.range(5.6, 7.6), rng.range(13, 21), 6);
  }
  for (let tries = 0, made = 0; tries < 900 && made < 2; tries++) {
    // Lighthouses stand where the land ends.
    const a = rng.range(0, 6.28);
    const [x, z] = [rng.range(-470, 470), rng.range(-470, 470)];
    if (at(x, z) < 3 || !free(x, z, 6) || roadDist(x, z) < 22 || !flatAt(x, z, 4, 4) || spread(x, z, 28)[0] > 0) continue;
    put('lighthouse', x, z, a, 5.4, rng.range(18, 24), 5.4);
    made++;
  }
  for (let k = 0; k < 3; k++) {
    const c = spot(11, 4);
    if (!c) continue;
    const turn = rng.range(0, 6.28);
    const ring = k % 2 === 1;
    const count = ring ? 9 : 8;
    for (let i = 0; i < count; i++) {
      if (rng.next() < 0.18) continue;
      const a = turn + (i / count) * 6.2832;
      const x = c.x + dsin(a) * 8.5;
      const z = c.z + dcos(a) * 8.5;
      if (ring) put('stone', x, z, a, rng.range(1.2, 1.9), rng.range(2.6, 4.8), 1.2, 1.5);
      else if (i % 2) put('column', x, z, a, 1.1, rng.range(1.6, 5.4), 1.1, 1.5);
      else put('ruin', x, z, a, rng.range(3, 5.4), rng.range(1.2, 3.4), 0.9, 2.5);
    }
    clear.push([c.x, c.z, 5]);
  }

  // --- Along the road: poles with wires, corner signs, and things in the way ---
  const wired = layout !== 'snake' && theme !== 'ember' && theme !== 'blossom';
  const lampSide = rng.next() < 0.5 ? -1 : 1;
  if (wired && !bare) {
    let last: [number, number, number] | null = null;
    for (let i = FIRST; i < n - 20; i += 9) {
      const p = beside(i, lampSide * (half + 5.4));
      const y = at(p.x, p.z);
      const bad = y < 2.5 || !free(p.x, p.z, 0.6) || inside('cave', i, 4) || Math.abs(y - ry[i]) > 5 || roadDist(p.x, p.z) < half + 3.5;
      if (bad) {
        last = null;
        continue;
      }
      kit.add({ kind: 'pole', x: p.x, z: p.z, y, yaw: p.yaw, w: 0.36, h: 8.2, d: 0.36, seed: rng.next(), to: last ?? undefined });
      last = [p.x, y + 7.6, p.z];
      clear.push([p.x, p.z, 1]);
    }
  }
  for (let i = 12; i < n - 16 && !bare; i += 2) {
    if (radiusAt(road, i) > 78 || inside('bridge', i, 2) || inside('cave', i, 2) || inside('village', i, 1)) continue;
    const a = dir(i - 2);
    let turn = dir(i + 2) - a;
    turn -= Math.floor(turn / 6.283185307179586 + 0.5) * 6.283185307179586;
    // Positive turns left (+X side), so the outside of the bend is the other one.
    const p = beside(i, (turn > 0 ? -1 : 1) * (half + 3.2));
    if (at(p.x, p.z) < 2 || !free(p.x, p.z, 0.5)) continue;
    loose('sign', p.x, p.z, p.yaw + (turn > 0 ? 0.5 : -0.5), 0.35);
    obstacles[obstacles.length - 1].look = turn > 0 ? 'left' : 'right';
  }
  let blocked = 0;
  for (let made = 0, tries = 0; made < rules.clutter && tries < 500 && !bare; tries++) {
    const i = Math.floor(rng.range(ends.start === 'gate' ? 16 : FIRST + 6, ends.goal === 'gate' ? n - 20 : n - LAST));
    if (Math.abs(i - blocked) < 5 || cuts.some((c) => (i > c.from - 3 && i < c.from + 10) || (i > c.to - 10 && i < c.to + 4)) || inside('bridge', i, 3) || inside('cave', i, 2) || gaps.some((g) => i > g.at - 14 && i < g.at + 18)) continue;
    const side = rng.next() < 0.5 ? -1 : 1;
    const calm = radiusAt(road, i) > 130 && radiusAt(road, Math.max(8, i - 5)) > 110;
    const p = beside(i, side * rng.range(half * 0.52, half - 0.7));
    const taken = obstacles.some((o) => (o.x - p.x) * (o.x - p.x) + (o.z - p.z) * (o.z - p.z) < 60);
    if (taken) continue;
    const k = rng.next();
    if (k < 0.5 || !calm) {
      // A stack you can ride through, at a price
      const kind = pick(['crate', 'barrel', 'bale'] as const);
      const wide = LOOSE[kind][0] * 2 + 0.15;
      for (let a = -1; a <= 1; a++) loose(kind, p.x + dcos(p.yaw) * a * wide, p.z - dsin(p.yaw) * a * wide, p.yaw);
      if (rng.next() < 0.6) loose(kind, p.x, p.z, p.yaw, LOOSE[kind][1] * 2);
    } else if (k < 0.72) {
      const hy = rng.range(0.7, 1.2);
      obstacles.push({ kind: 'rock', x: p.x, z: p.z, y: at(p.x, p.z) + hy * 0.55, hx: rng.range(0.8, 1.2), hy, hz: rng.range(0.8, 1.3), yaw: rng.range(0, 6.28), pitch: 0, breakable: false });
    } else if (k < 0.86) {
      // Half a road block
      obstacles.push({ kind: 'wall', x: p.x, z: p.z, y: at(p.x, p.z) + 0.5, hx: 1.25, hy: 0.6, hz: 0.35, yaw: p.yaw, pitch: 0, breakable: false, look: 'block' });
    } else {
      // A small kicker, just for the fun of it
      const [dx, dz] = [dsin(p.yaw), dcos(p.yaw)];
      kicker(p.x + dx * 2.5, p.z + dz * 2.5, dx, dz, 1.35, 5.5, 1.25, at(p.x - dx * 3, p.z - dz * 3), 'small');
    }
    blocked = i;
    made++;
  }

  // --- Fences and walls out in the open, across the shortest way ---
  for (let made = 0, tries = 0; made < rules.walls && tries < 500 && !bare; tries++) {
    const i = Math.floor(rng.range(16, n - 40));
    const j = Math.min(n - 14, i + Math.floor(rng.range(30, 120)));
    const t = rng.range(0.25, 0.75);
    const yaw = heading(road[j * 2] - road[i * 2], road[j * 2 + 1] - road[i * 2 + 1]);
    const [ux, uz] = [dcos(yaw), -dsin(yaw)];
    const [x, z] = [lerp(road[i * 2], road[j * 2], t) + rng.range(-40, 40), lerp(road[i * 2 + 1], road[j * 2 + 1], t) + rng.range(-40, 40)];
    const wood = made % 2 === 0;
    const count = Math.floor(rng.range(4, 9));
    let ok = true;
    for (let k = 0; k < count && ok; k++) ok = open(x + ux * k * 5.8, z + uz * k * 5.8, 4) && flatAt(x + ux * k * 5.8, z + uz * k * 5.8, 4, 2.4);
    if (!ok) continue;
    for (let k = 0; k < count * (wood ? 2 : 1); k++) {
      const [px, pz] = [x + ux * k * (wood ? 3 : 6), z + uz * k * (wood ? 3 : 6)];
      if (wood) obstacles.push({ kind: 'fence', x: px, z: pz, y: at(px, pz) + 0.6, hx: 1.5, hy: 0.6, hz: 0.07, yaw, pitch: 0, breakable: true });
      else obstacles.push({ kind: 'wall', x: px, z: pz, y: at(px, pz) + 0.75, hx: 3, hy: 0.95, hz: 0.4, yaw, pitch: 0, breakable: false });
    }
    made++;
  }

  // --- Rocks, mostly in fields of them, with a few giants ---
  const rock = (x: number, z: number, big: number): void => {
    const hy = rng.range(0.5, 1.3) * big;
    obstacles.push({ kind: 'rock', x, z, y: spread(x, z, big)[0] + hy * 0.6, hx: rng.range(0.9, 2.1) * big, hy, hz: rng.range(0.9, 2) * big, yaw: rng.range(0, 6.28), pitch: 0, breakable: false });
  };
  for (let made = 0, tries = 0; made < rules.rocks * stones * (bare ? 0.2 : 1) && tries < 5000; tries++) {
    const x = rng.range(-470, 470);
    const z = rng.range(-470, 470);
    const k = rng.next();
    const big = k > 0.96 ? 4.2 : k > 0.82 ? 2.2 : 1;
    if (!open(x, z, 2 + big * 1.5)) continue;
    rock(x, z, big);
    made++;
    // Smaller ones lie where they rolled off.
    if (big > 1) {
      clear.push([x, z, big * 1.6]);
      for (let c = 0; c < 4; c++) {
        const a = rng.range(0, 6.28);
        const px = x + dsin(a) * big * 2.6;
        const pz = z + dcos(a) * big * 2.6;
        if (open(px, pz, 1.5)) rock(px, pz, big * 0.32), made++;
      }
    }
  }

  // --- Trees and bushes ---
  const cellHas = new Set<number>();
  const kinds = TREES[theme];
  const total = trees.length + rules.trees * woods * (bare ? 0.35 : 1) * (theme === 'desert' || theme === 'ember' || theme === 'moor' ? 0.65 : 1);
  for (let tries = 0; tries < total * 9 && trees.length < total; tries++) {
    const x = rng.range(-480, 480);
    const z = rng.range(-480, 480);
    // Woods with clearings, not an even scatter.
    const wood = noise2(x / 60, z / 60, ns + 11);
    if (wood < 0.42 + rng.next() * 0.25) continue;
    if (!open(x, z, 2.5) || !flatAt(x, z, 2, 1.7)) continue;
    const id = Math.floor((x + HALF) / 6) * 1000 + Math.floor((z + HALF) / 6);
    if (cellHas.has(id)) continue;
    cellHas.add(id);
    // A few old giants among them.
    const scale = rng.next() < 0.07 ? rng.range(2.1, 3) : rng.range(0.9, 1.9);
    // One kind leads in each wood.
    const lead = kinds[Math.floor(noise2(x / 95 + 9, z / 95, ns + 14) * 0.999 * kinds.length)];
    trees.push({ x, z, scale, yaw: rng.range(0, 6.28), kind: rng.next() < 0.7 ? lead : pick(kinds) });
    obstacles.push({ kind: 'tree', x, z, y: at(x, z) + 2.2 * scale, hx: 0.3 * scale, hy: 2.2 * scale, hz: 0.3 * scale, yaw: 0, pitch: 0, breakable: false });
  }
  for (let made = 0, tries = 0; made < total * 0.6 && tries < 6000; tries++) {
    const x = rng.range(-480, 480);
    const z = rng.range(-480, 480);
    if (roadDist(x, z) < half + 2.5 || at(x, z) < 2 || !free(x, z, 0.5) || !site.solidLand(x, z) || !flatAt(x, z, 1.5, 2)) continue;
    trees.push({ x, z, scale: rng.range(0.6, 1.5), yaw: rng.range(0, 6.28), kind: BUSH });
    made++;
  }
  return trees;
}
/** Half the width of a fallen trunk. */
const LOG = 1.5;
const RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
/** Half sizes. */
export const LOOSE = { crate: [0.55, 0.55, 0.55], barrel: [0.42, 0.55, 0.42], bale: [0.75, 0.5, 0.5], sign: [0.95, 0.75, 0.09] } as const;

function nearest(road: Float32Array, x: number, z: number): number {
  let best = 0;
  let d = 1e18;
  for (let i = 0; i < road.length; i += 2) {
    const q = (road[i] - x) * (road[i] - x) + (road[i + 1] - z) * (road[i + 1] - z);
    if (q < d) (d = q), (best = i / 2);
  }
  return best;
}

/** Circles nothing else may stand in, sorted into squares so asking stays quick. */
class Taken {
  private readonly squares = new Map<number, [number, number, number][]>();
  private static key = (x: number, z: number): number => Math.floor((x + 1024) / 32) * 256 + Math.floor((z + 1024) / 32);

  push(c: [number, number, number]): void {
    for (let x = Math.floor((c[0] - c[2]) / 32); x <= Math.floor((c[0] + c[2]) / 32); x++) for (let z = Math.floor((c[1] - c[2]) / 32); z <= Math.floor((c[1] + c[2]) / 32); z++) {
      const k = Taken.key(x * 32, z * 32);
      const list = this.squares.get(k);
      if (list) list.push(c);
      else this.squares.set(k, [c]);
    }
  }
  free(x: number, z: number, r: number): boolean {
    for (let i = Math.floor((x - r) / 32); i <= Math.floor((x + r) / 32); i++) for (let j = Math.floor((z - r) / 32); j <= Math.floor((z + r) / 32); j++) {
      const list = this.squares.get(Taken.key(i * 32, j * 32));
      if (list) for (const [cx, cz, cr] of list) if ((cx - x) * (cx - x) + (cz - z) * (cz - z) < (cr + r) * (cr + r)) return false;
    }
    return true;
  }
}
