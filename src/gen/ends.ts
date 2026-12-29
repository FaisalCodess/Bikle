import { clamp, lerp, smooth01 } from '../sim/dmath';
import { noise2, type Rng } from '../sim/rng';
import { besidePath } from './cuts';
import type { Kit } from './kit';
import type { Gap, Pond, Stretch } from './map';
import { heading, radiusAt, STEP } from './road';
import type { Rules } from './rules';
import type { Difficulty, GoalKind, StartKind } from './spec';

/** Road points kept free at either end for whatever stands there. */
export const FIRST = 26;
export const LAST = 46;
/** The goal line is this many points before the end of the road. */
export const RUNOFF = 13;

/** Something you ride on that isn't ground: road points `from` to `to`, `y` at each, `half` metres to either side. */
export interface Deck { from: number; to: number; y: number[]; half: number; look: 'bridge' | 'none'; rail: boolean; legs: boolean }

/** Where a ride begins and where it ends, as built. */
export interface Ends {
  start: StartKind;
  goal: GoalKind;
  decks: Deck[];
  /** Jumps that belong to the goal. */
  jumps: Gap[];
  /** Road points with no ground under them. */
  air: [number, number][];
  /** Extra width, and how sharply the ground falls off beside it. */
  shelf: [number, number, number][];
  steep: [number, number, number][];
  caves: Stretch[];
  /** Shortcuts may leave the road from the first of these points on, and come back up to the last. */
  free: [number, number];
  /** Fire at the bottom of the volcano. */
  fire: Pond | null;
  paved: [number, number][];
}

export interface EndSite {
  rng: Rng;
  rules: Rules;
  difficulty: Difficulty;
  road: Float32Array;
  ry: Float32Array;
  ns: number;
  starts: StartKind[];
  goals: GoalKind[];
  /** Runs over the land near a place, changing its height. */
  shape(x: number, z: number, r: number, to: (x: number, z: number, h: number) => number): void;
}

const BED = -6;

export function planEnds(site: EndSite): Ends {
  const { road, ry, ns, rules } = site;
  const n = road.length / 2;
  const gi = n - RUNOFF;
  const ends: Ends = { start: 'gate', goal: 'gate', decks: [], jumps: [], air: [], shelf: [], steep: [], caves: [], fire: null, paved: [], free: [0, n] };
  const at = (i: number): [number, number] => [road[i * 2], road[i * 2 + 1]];
  const straight = (a: number, b: number): boolean => {
    for (let k = a; k <= b; k++) if (radiusAt(road, k) < 200) return false;
    return true;
  };
  /** How far the rest of the road stays away from points a to b. */
  const room = (a: number, b: number): number => {
    let best = 1e9;
    for (let i = a; i <= b; i += 2) for (let j = 0; j < n; j += 2) if (j < a - 14 || j > b + 14) best = Math.min(best, (road[i * 2] - road[j * 2]) ** 2 + (road[i * 2 + 1] - road[j * 2 + 1]) ** 2);
    return Math.sqrt(best);
  };
  const [startRoom, goalRoom] = [room(0, 14), room(gi - 6, n - 1)];
  /** Digs the sea in under points a to b. The land ends in a cliff just past `a`. */
  const sea = (a: number, b: number, r: number): void => {
    const [ax, az] = at(a);
    const [bx, bz] = at(b);
    const l = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2);
    const [dx, dz] = [(bx - ax) / l, (bz - az) / l];
    site.shape((ax + bx) / 2, (az + bz) / 2, l / 2 + r + 12, (x, z, h) => {
      const f = (x - ax) * dx + (z - az) * dz;
      const o = clamp(f, 0, l);
      const d = Math.sqrt((x - ax - dx * o) ** 2 + (z - az - dz * o) ** 2) + (noise2(x / 15, z / 15, ns + 41) - 0.5) * 15;
      return lerp(h, Math.min(h, BED), smooth01((r - d) / 6) * smooth01((f - 1.5) / 3));
    });
  };
  /** An islet round points a to b. */
  const islet = (a: number, b: number, r: number, top: number, soft: number): void => {
    const [ax, az] = at(a);
    const [bx, bz] = at(b);
    const l = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2) + 1e-6;
    site.shape((ax + bx) / 2, (az + bz) / 2, l / 2 + r + 8, (x, z, h) => {
      const o = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l), 0, 1);
      const d = Math.sqrt((x - ax - (bx - ax) * o) ** 2 + (z - az - (bz - az) * o) ** 2) + (noise2(x / 9, z / 9, ns + 42) - 0.5) * 6;
      return Math.max(h, lerp(BED, top, smooth01((r - d) / soft)));
    });
  };
  const jump = (i: number, pace?: number): void => {
    const [dx, dz] = [road[i * 2 + 2] - road[i * 2 - 2], road[i * 2 + 3] - road[i * 2 - 1]];
    const l = Math.sqrt(dx * dx + dz * dz);
    ends.jumps.push({ x: road[i * 2], z: road[i * 2 + 1], dx: dx / l, dz: dz / l, at: i, length: 0, plain: true, pace });
  };
  const deck = (from: number, to: number, y: number | ((i: number) => number), half: number, look: Deck['look'] = 'none', rail = false, legs = false): void => {
    ends.decks.push({ from, to, half, look, rail, legs, y: Array.from({ length: to - from + 1 }, (_, k) => (typeof y === 'number' ? y : y(from + k))) });
  };
  const all = (from: number, to: number, y: (i: number) => number): void => {
    for (let i = Math.max(0, from); i <= Math.min(n - 1, to); i++) ry[i] = y(i);
  };

  // --- The start ---
  const h0 = ry[FIRST - 1];
  const cap = rules.half + 1.5;
  const starts: Record<StartKind, () => boolean> = {
    gate: () => true,
    stairs() {
      const top = h0 + 10.5;
      const y20 = ry[21];
      all(0, 9, () => top);
      all(10, 20, (i) => lerp(top, y20, (i - 9) / 12));
      ends.shelf.push([0, 9, 5]);
      ends.steep.push([0, 21, 2.5]);
      ends.paved.push([0, 21]);
      return top - y20 < 14.5;
    },
    cave() {
      ends.caves.push({ kind: 'cave', from: 1, to: 13 });
      all(0, 14, () => ry[14]);
      return true;
    },
    skijump() {
      const low = Math.max(ry[18], ry[22], 5);
      const top = low + 21;
      const y = (i: number): number => (i <= 8 ? top : i <= 16 ? lerp(top, low + 3.4, smooth01((i - 8) / 8) * 0.35 + ((i - 8) / 8) * 0.65) : low + 3.4 + (i - 16) * 0.35);
      deck(1, 18, y, cap, 'bridge', true, true);
      ends.air.push([0, 19]);
      all(0, 18, y);
      return true;
    },
    pier() {
      if (startRoom < 58 || h0 > 19) return false;
      const y = (i: number): number => lerp(4.6, ry[FIRST - 1], smooth01((i - 11) / 14));
      all(0, FIRST - 1, y);
      sea(13, 0, 34);
      deck(0, 13, y, cap, 'bridge', true, true);
      ends.air.push([0, 12]);
      return true;
    },
    ship() {
      if (startRoom < 60 || h0 > 18) return false;
      all(12, FIRST - 1, (i) => lerp(7, h0, smooth01((i - 12) / 13)));
      all(0, 11, () => 7.6);
      sea(15, 0, 36);
      deck(0, 11, 7.6, 7.4);
      deck(11, 15, (i) => lerp(7.6, ry[15], (i - 11) / 4), 4.6, 'bridge', false, true);
      ends.air.push([0, 14]);
      return true;
    },
    barn() {
      all(0, 14, () => ry[14]);
      ends.shelf.push([0, 13, 8]);
      return true;
    },
    castle() {
      all(0, 16, () => ry[16]);
      ends.shelf.push([0, 13, 17]);
      ends.steep.push([0, 13, 6]);
      ends.paved.push([0, 13]);
      return startRoom > 58;
    },
    cliff() {
      const low = ry[14];
      all(0, 12, () => low + 14);
      ends.shelf.push([0, 12, 7]);
      ends.steep.push([0, 13, 7]);
      return true;
    },
    balloon() {
      const low = Math.max(ry[14], ry[20], 5);
      deck(1, 12, low + 15, cap, 'bridge', true);
      ends.air.push([0, 13]);
      all(0, 12, () => low + 15);
      return true;
    },
  };
  for (const kind of site.starts) {
    const [y, lists] = [ry.slice(), [ends.decks, ends.air, ends.shelf, ends.steep, ends.caves, ends.paved]];
    if (straight(3, 14) && starts[kind]()) {
      ends.start = kind;
      break;
    }
    ry.set(y);
    for (const l of lists) l.length = 0;
  }

  // --- The goal ---
  const lip = gi - 6;
  /** Where the far side of the last jump begins. */
  const land = lip + (site.difficulty === 'extreme' ? 6 : site.difficulty === 'hard' ? 5 : 4);
  const from = n - LAST;
  /** Brings the road to `top` at the lip, level for the last few metres. False if that would be too steep. */
  const climb = (top: number, flat = 5, to = lip): boolean => {
    const e = Math.max(from, to - flat - Math.ceil(Math.abs(top - ry[from]) / 0.8) - 5);
    const y0 = ry[e];
    const run = to - flat - e;
    if (Math.abs(top - y0) > run * STEP * 0.27) return false;
    all(e, n - 1, (i) => (i >= to - flat ? top : lerp(y0, top, (i - e) / run)));
    for (let pass = 0; pass < 2; pass++) {
      const s = ry.slice();
      for (let i = e - 2; i < to - flat + 2; i++) ry[i] = (s[i - 1] + s[i] + s[i + 1]) / 3;
    }
    return true;
  };
  const wet = Math.min(36, goalRoom - rules.half - 14);
  const y0 = ry[n - 20];
  const goals: Record<GoalKind, () => boolean> = {
    gate: () => true,
    sky() {
      if (wet < 25 || !climb(clamp(ry[from] + 11, 19, 60))) return false;
      sea(lip, n - 1, wet);
      ends.air.push([lip + 1, n]);
      deck(land, gi + 10, ry[lip] - 0.4, 12.5);
      jump(lip);
      return true;
    },
    balloon() {
      if (wet < 24 || !climb(Math.max(12, y0 + 3))) return false;
      sea(lip, n - 1, wet);
      ends.air.push([lip + 1, n]);
      deck(land, gi + 10, ry[lip] - 0.5, 10, 'bridge', true);
      jump(lip);
      return true;
    },
    volcano() {
      const rim = clamp(ry[from] + 17, 25, 62);
      if (goalRoom < 62 || !climb(rim)) return false;
      // The lip is on the rim, and everything after it over the fire.
      const [cx, cz] = at(gi + 1);
      site.shape(cx, cz, 118, (x, z, h) => {
        const d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2) + (noise2(x / 21, z / 21, ns + 43) - 0.5) * 7;
        const cone = rim - Math.max(0, d - 31) * 0.52 + (noise2(x / 12, z / 12, ns + 44) - 0.5) * 3.4 * smooth01((d - 32) / 10);
        return d < 31 ? lerp(rim + 0.4, rim - 21, smooth01((29.5 - d) / 9)) : Math.max(h, cone);
      });
      ends.fire = { x: cx, z: cz, r: 30, level: rim - 14, fire: true };
      ends.air.push([lip + 1, n]);
      ends.steep.push([lip - 14, lip, 9]);
      deck(land, gi + 7, rim - 0.4, 10, 'bridge', true);
      jump(lip);
      return true;
    },
    isle() {
      const two = site.difficulty !== 'easy';
      const first = two ? lip - 12 : lip;
      if (wet < 24 || !climb(5.2, 4, first)) return false;
      sea(first, n - 1, wet);
      if (two) {
        islet(first + 5, lip - 1, 12, 4.2, 6);
        jump(first, 29);
        ends.air.push([first + 1, first + 3]);
        ends.steep.push([first, lip + 1, 4]);
        ends.shelf.push([first + 4, lip, -1.5]);
      }
      islet(land + 1, gi + 8, 17, 4.2, 9);
      ends.air.push([lip + 1, land - 1]);
      ends.steep.push([land - 1, n, 5]);
      all(first + 2, n - 1, () => 4.4);
      jump(lip);
      return true;
    },
    ship() {
      if (wet < 25 || !climb(9)) return false;
      sea(lip, n - 1, wet);
      ends.air.push([lip + 1, n]);
      deck(land, gi + 10, 8.2, 8.4);
      jump(lip);
      return true;
    },
    temple() {
      const e = ry[gi - 17];
      if (goalRoom < 52) return false;
      const top = e + 9.5;
      all(gi - 16, gi - 6, (i) => lerp(e, top, (i - gi + 17) / 12));
      all(gi - 5, n - 1, () => top);
      ends.shelf.push([gi - 5, n, 9]);
      ends.steep.push([gi - 17, n, 3]);
      ends.paved.push([gi - 17, n]);
      return true;
    },
    castle() {
      if (goalRoom < 62) return false;
      const y = Math.max(7, y0);
      if (!climb(y, 8, gi - 9)) return false;
      ends.shelf.push([gi - 4, n, 18]);
      ends.steep.push([gi - 5, n, 7]);
      ends.paved.push([gi - 4, n]);
      const [ax, az] = at(gi - 9);
      jump(gi - 9);
      Object.assign(ends.jumps[0], { x: ax, z: az, length: 15, plain: false });
      return true;
    },
    pier() {
      if (wet < 25 || !climb(6.2, 3, gi - 11)) return false;
      sea(gi - 11, n - 1, wet);
      const [a, b] = [gi - 7, gi - 7 + (land - lip)];
      ends.air.push([gi - 10, n]);
      deck(gi - 12, a, 6.2, cap, 'bridge', true, true);
      deck(b, gi + 10, 6.2, cap + 1, 'bridge', true, true);
      jump(a);
      const p = besidePath(road, gi + 5, cap + 14);
      site.shape(p.x, p.z, 16, (x, z, h) => Math.max(h, lerp(BED, 4, smooth01((11 - Math.sqrt((x - p.x) ** 2 + (z - p.z) ** 2) + (noise2(x / 6, z / 6, ns + 45) - 0.5) * 5) / 5))));
      return true;
    },
    rig() {
      if (wet < 27 || !climb(14)) return false;
      sea(lip, n - 1, wet);
      ends.air.push([lip + 1, n]);
      deck(land, gi + 9, 13.4, 14);
      jump(lip);
      return true;
    },
    cave() {
      all(gi - 14, n - 1, () => ry[gi - 14]);
      ends.caves.push({ kind: 'cave', from: gi - 11, to: n - 2 });
      return true;
    },
  };
  for (const kind of site.goals) {
    if (kind !== 'gate' && !straight(kind === 'volcano' || kind === 'sky' ? lip - 5 : gi - 13, n - 4)) continue;
    const y = ry.slice();
    if (goals[kind]()) {
      ends.goal = kind;
      break;
    }
    ry.set(y);
  }
  ends.free = [CLEAR[ends.start], ends.goal === 'gate' || ends.goal === 'cave' ? gi - 14 : ends.goal === 'temple' ? gi - 20 : Math.min(...ends.jumps.map((g) => g.at)) - 13];
  return ends;
}

/** From where on the road is just a road again. */
const CLEAR: Record<StartKind, number> = { gate: 14, stairs: 24, cave: 18, skijump: 30, pier: 18, ship: 20, barn: 16, castle: 18, cliff: 26, balloon: 28 };

/** What stands at either end: decks to ride on, walls and masts to look at. */
export function dressEnds(ends: Ends, road: Float32Array, ry: Float32Array, rules: Rules, kit: Kit, at: (x: number, z: number) => number, rng: Rng, taken: (x: number, z: number, r: number) => void): void {
  const n = road.length / 2;
  const gi = n - RUNOFF;
  const half = rules.half;
  const place = (i: number, lat = 0): { x: number; z: number; yaw: number } => besidePath(road, i, lat);
  for (const d of ends.decks) {
    for (let i = d.from; i < d.to; i++) {
      const [x0, z0, x1, z1] = [road[i * 2], road[i * 2 + 1], road[i * 2 + 2], road[i * 2 + 3]];
      const l = Math.sqrt((x1 - x0) ** 2 + (z1 - z0) ** 2);
      const [a, b] = [d.y[i - d.from], d.y[i - d.from + 1]];
      const slope = (b - a) / l;
      const [x, z, y, yaw] = [(x0 + x1) / 2, (z0 + z1) / 2, (a + b) / 2, heading((x1 - x0) / l, (z1 - z0) / l)];
      kit.obstacles.push({ kind: 'deck', x, z, y: y - 0.28, hx: d.half, hy: 0.28, hz: (l / 2) * Math.sqrt(1 + slope * slope) + 0.14, yaw, pitch: -slope * (1 - (slope * slope) / 3), breakable: false, look: d.look });
      if (d.rail) {
        for (const s of [-1, 1]) kit.solid('wall', { x, z, yaw }, s * (d.half + 0.15), 0, Math.min(a, b), Math.max(a, b) + 0.95, 0.15, l / 2, 'none');
        kit.add({ kind: d.legs ? 'trestle' : 'rail', x, z, y, yaw, w: d.half * 2, h: slope, d: l, seed: i });
      }
      if (d.legs && i % 3 === 0) kit.add({ kind: 'legs', x, z, y: y - 0.6, yaw, w: d.half * 2, h: Math.max(1, y - at(x, z)), d: l, seed: rng.next() });
    }
  }
  for (let i = 0; i < FIRST; i += 2) taken(road[i * 2], road[i * 2 + 1], ends.start === 'gate' ? half + 2 : half + (ends.start === 'castle' ? 20 : 9));
  if (ends.goal !== 'gate') for (let i = gi - 12; i < n; i += 2) taken(road[i * 2], road[i * 2 + 1], half + (i < gi - 6 ? 4 : ends.goal === 'castle' ? 21 : 15));

  /** A ring of walls and towers round points a to b, open at `door`. */
  const keep = (a: number, b: number, door: number, y: number): void => {
    const lat = half + 14;
    for (const s of [-1, 1]) {
      for (const i of [a, b]) kit.add({ kind: 'tower', ...place(i, s * lat), y: y - 1, w: 6, h: 15, d: 6, seed: rng.next() });
      const mid = place((a + b) >> 1, s * lat);
      kit.add({ kind: 'rampart', ...mid, yaw: mid.yaw + 1.5707963267948966, y, w: (b - a) * STEP - 5, h: 7, d: 1.8, seed: rng.next() });
      // Either side of the way in
      const wide = lat - half - 5;
      kit.add({ kind: 'rampart', ...place(door, s * (half + 2 + wide / 2)), y, w: wide, h: 8.5, d: 2, seed: rng.next() });
      kit.add({ kind: 'flag', ...place(door, s * (half + 2.4)), y: y + 8.5, w: 1, h: 6, d: 1, seed: rng.next() });
    }
    kit.add({ kind: 'rampart', ...place(door === a ? b : a), y, w: lat * 2 - 5, h: 7, d: 1.8, seed: rng.next() });
    kit.add({ kind: 'gatehouse', ...place(door), y, w: half * 2 + 4, h: 9.5, d: 3, seed: rng.next() });
    kit.solid('wall', place(door), 0, 0, y + 9.5, y + 13, half + 3, 1.5);
  };

  const y0 = ry[6];
  switch (ends.start) {
    case 'stairs':
      kit.add({ kind: 'stairs', ...place(9), y: 0, w: half * 2 + 3, h: 0, d: 0, seed: rng.next(), span: [9, 21] });
      for (const s of [-1, 1]) for (let i = 1; i <= 9; i += 2) kit.add({ kind: i === 9 ? 'obelisk' : 'column', ...place(i, s * (half + 4.6)), y: y0, w: i === 9 ? 1.8 : 1.2, h: i === 9 ? 8 : 5.4, d: 1.2, seed: rng.next() });
      break;
    case 'skijump': {
      const p = place(2, half + 4);
      kit.add({ kind: 'flag', ...p, y: y0 - 1, w: 1, h: 7, d: 1, seed: rng.next() });
      break;
    }
    case 'pier':
      for (const s of [-1, 1]) for (const i of [3, 9]) {
        const p = place(i, s * (half + 7 + rng.next() * 4));
        if (at(p.x, p.z) < -2) kit.add({ kind: 'boat', ...p, yaw: p.yaw + rng.range(-0.3, 0.3), y: 0, w: 2.8, h: 7.5, d: 8, seed: rng.next() });
      }
      break;
    case 'ship': {
      // Bow out to sea, stern to the shore
      const p = place(4);
      kit.add({ kind: 'galleon', ...p, yaw: p.yaw + 3.141592653589793, y: 0, w: 16.6, h: 7.6, d: 54, seed: rng.next() });
      break;
    }
    case 'barn': {
      const p = place(5);
      const w = half * 2 + 3;
      kit.add({ kind: 'barn', ...p, y: y0, w, h: 9, d: 30, seed: rng.next() });
      for (const s of [-1, 1]) kit.solid('wall', p, s * (w / 2 + 0.3), 0, y0 - 1.5, y0 + 9, 0.3, 15);
      kit.solid('wall', p, 0, -15.3, y0 - 1.5, y0 + 12, w / 2, 0.3);
      kit.solid('wall', p, 0, 0, y0 + 9.4, y0 + 13, w / 2, 15);
      break;
    }
    case 'castle': keep(0, 11, 11, y0); break;
    case 'cliff':
      for (const s of [-1, 1]) kit.add({ kind: 'flag', ...place(12, s * (half + 1.6)), y: y0, w: 1, h: 6, d: 1, seed: rng.next() });
      break;
    case 'balloon':
      kit.add({ kind: 'airship', ...place(6), y: y0, w: half * 2 + 3, h: 26, d: 44, seed: rng.next() });
      break;
    default: // Nothing but a line across the road, and the paddock round it
  }

  const g = ry[gi];
  const deck = ends.decks.find((d) => d.to > gi);
  const mid = deck ? (deck.from + deck.to) / 2 : gi;
  const [m0, m1] = [place(Math.floor(mid)), place(Math.ceil(mid))];
  const middle = { x: (m0.x + m1.x) / 2, z: (m0.z + m1.z) / 2, yaw: m0.yaw };
  const long = deck ? (deck.to - deck.from) * STEP : 0;
  const top = deck ? deck.y[0] : g;
  switch (ends.goal) {
    case 'sky':
      kit.add({ kind: 'skyisle', ...middle, y: top, w: deck!.half * 2, h: 17, d: long, seed: rng.next() });
      break;
    case 'balloon': case 'volcano':
      kit.add({ kind: 'airship', ...middle, y: top, w: deck!.half * 2, h: 30, d: long, seed: rng.next() });
      break;
    case 'ship': {
      kit.add({ kind: 'galleon', ...middle, y: 0, w: deck!.half * 2 + 1.8, h: top, d: long + 5, seed: rng.next() });
      kit.solid('post', middle, 0, long / 2 - 9, top - 2, top + 30, 0.6, 0.6);
      break;
    }
    case 'rig':
      kit.add({ kind: 'rig', ...middle, y: top, w: deck!.half * 2, h: 24, d: long, seed: rng.next() });
      for (const s of [-1, 1]) for (const f of [-1, 1]) kit.solid('post', middle, s * (deck!.half - 1.5), f * (long / 2 - 1.5), -6, top - 0.6, 1, 1);
      kit.solid('wall', middle, deck!.half - 3, long / 2 - 9, top, top + 6, 2.6, 6);
      break;
    case 'pier': {
      const p = place(gi + 5, half + 15.5);
      kit.add({ kind: 'lighthouse', ...p, y: at(p.x, p.z), w: 6, h: 25, d: 6, seed: rng.next() });
      break;
    }
    case 'temple': {
      kit.add({ kind: 'stairs', ...place(gi - 17), y: 0, w: half * 2 + 3, h: 0, d: 0, seed: rng.next(), span: [gi - 17, gi - 5] });
      const p = place(gi + 2);
      const w = half * 2 + 10;
      kit.add({ kind: 'hall', ...p, y: g, w, h: 13, d: 42, seed: rng.next() });
      for (const s of [-1, 1]) for (let i = 0; i < 7; i++) kit.solid('post', p, (s * w) / 2, (i / 6 - 0.5) * 42, g - 1.5, g + 13, 1, 1);
      break;
    }
    case 'castle': keep(gi - 4, gi + 11, gi - 4, g); break;
    case 'isle': {
      for (const s of [-1, 1]) {
        const p = place(gi + 6, s * (half + 5));
        if (at(p.x, p.z) > 2) kit.add({ kind: 'totem', ...p, y: at(p.x, p.z) - 0.3, yaw: p.yaw + 3.1416, w: 1.8, h: 8, d: 1.8, seed: rng.next() });
      }
      break;
    }
    case 'cave':
      for (const s of [-1, 1]) for (let i = gi - 9; i < n - 2; i += 2) {
        const w = rng.range(0.9, 1.9);
        const p = place(i, s * (half + 1.2 + rng.next()));
        kit.add({ kind: 'crystal', ...p, y: ry[i] - 0.3, w, h: w * rng.range(2.2, 3.2), d: w, seed: rng.next() });
      }
      break;
    default: // A gate over the road
  }
}
