import { clamp, dcos, dsin, lerp } from '../sim/dmath';
import type { Rng } from '../sim/rng';
import type { Way } from '../sim/pilot';
import type { Gap } from './map';
import { heading, radiusAt, spread, STEP } from './road';
import type { Rules } from './rules';

/**
 * What gets you across: islets to hop, pillars standing in a chasm or in the sea, the stumps of a fallen bridge,
 * a giant trunk to balance over, a gap to clear in one go, a cleft through a mountain, a cave, or a cliff to fly off.
 */
export type CutKind = 'isles' | 'stacks' | 'ruin' | 'log' | 'jump' | 'gully' | 'tunnel' | 'leap';

/**
 * A way to skip a piece of road. Nothing on the map says so: no trail, no sign, no flag. All there is to see is
 * what stands in the water or the ravine. The line itself is only what the robot rides to prove that it works.
 */
export interface Cut {
  kind: CutKind;
  /** Road points where it leaves and comes back. */
  from: number;
  to: number;
  path: Float32Array; // x, z pairs, about STEP apart
  y: Float32Array;
  /** Per path point: 1 on solid ground, 0 where there is only air, water or something built. */
  solid: Float32Array;
  /** Per path point: how far the ground must be good to either side. */
  wide: Float32Array;
  half: number;
  /** Path points carried by something other than the ground. */
  planks: { from: number; to: number; look: 'log' | 'ruin' }[];
  /** Islets and pillars on the way: first and last path point, and how high. */
  pads: [number, number, number][];
  /** The stretch that was made for it; the rest is open country. */
  core: [number, number];
  /** Where to press jump. */
  jumps: Gap[];
  /** Path points with rock overhead. */
  roof: [number, number] | null;
  /** A chasm dug across it: middle, direction, length to cross and half width. */
  pit: [number, number, number, number, number, number] | null;
  /** Seconds the robot gained by taking it, or null if it couldn't. */
  saves: number | null;
}

export interface CutSite {
  rng: Rng;
  rules: Rules;
  road: Float32Array;
  ry: Float32Array;
  natural(x: number, z: number): number;
  roadDist(x: number, z: number): number;
  /** Carves a chasm across a shortcut: `long` metres to cross, `wide` metres from end to end. */
  dig(x: number, z: number, dx: number, dz: number, long: number, wide: number): void;
  /** Which trick to try first: another one every day. */
  taste: number;
  /** The largest part of the road one shortcut may save. */
  most: number;
  /** Can a trail join the road here? */
  open(i: number): boolean;
}

const WET = 1.3;
const GRADE = 0.42;
/** Ways to leave the road and to come back: how far to turn off it, at either end, and how wide the curve swings. */
const BENDS = [[0.35, 0.35, 0.8], [0.55, 0.45, 0.9], [0.2, 0.3, 1.1], [0.6, 0.6, 0.6], [0.45, 0.6, 1.3], [0.62, 0.35, 1.2], [0.1, 0.1, 1]] as const;

/** Finds the places where leaving the road pays, and works out how to get across whatever is in the way. */
export function planCuts(site: CutSite, want: number): Cut[] {
  const { rng, road } = site;
  const n = road.length / 2;
  const all: { i: number; j: number; score: number }[] = [];
  for (let i = 12; i < n - 50; i += 3) {
    if (!site.open(i)) continue;
    for (let j = i + 30; j < n - 26; j += 3) {
      const dx = road[j * 2] - road[i * 2];
      const dz = road[j * 2 + 1] - road[i * 2 + 1];
      const d = Math.sqrt(dx * dx + dz * dz);
      const gain = (j - i) * STEP - d * 1.12;
      // Worth it, but never most of the map.
      if (d < 64 || d > 620 || gain < 72 || gain > n * STEP * site.most || !site.open(j)) continue;
      all.push({ i, j, score: (Math.min(gain, 420) / (d + 160)) * (0.45 + rng.next()) });
    }
  }
  all.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  const cuts: Cut[] = [];
  const used = new Set<CutKind>();
  let left = 700;
  for (const { i, j } of all) {
    if (cuts.length >= want || left-- <= 0) break;
    if (cuts.some((c) => Math.abs(c.from - i) < 10 || Math.abs(c.to - j) < 10 || Math.abs(c.to - i) < 8 || Math.abs(c.from - j) < 8)) continue;
    const c = tryCut(site, i, j, used, cuts, left > 260);
    if (!c) continue;
    used.add(c.kind);
    cuts.push(c);
  }
  return cuts;
}

function tooClose(a: Float32Array, b: Float32Array): boolean {
  for (let i = 0; i < a.length; i += 6) for (let j = 0; j < b.length; j += 6) if ((a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2 < 32 * 32) return true;
  return false;
}

/** Does a path come too near a chasm that isn't its own? */
function crosses(pit: NonNullable<Cut['pit']>, path: Float32Array): boolean {
  const [x, z, dx, dz, long, wide] = pit;
  for (let i = 0; i < path.length; i += 4) {
    const [px, pz] = [path[i] - x, path[i + 1] - z];
    if (Math.abs(px * dx + pz * dz) < long / 2 + 14 && Math.abs(px * dz - pz * dx) < wide + 14) return true;
  }
  return false;
}

function tryCut(site: CutSite, i: number, j: number, used: Set<CutKind>, others: Cut[], picky: boolean): Cut | null {
  const { rng, rules, road, ry } = site;
  const way = (k: number): [number, number] => {
    const dx = road[k * 2 + 2] - road[k * 2 - 2];
    const dz = road[k * 2 + 3] - road[k * 2 - 1];
    const l = Math.sqrt(dx * dx + dz * dz);
    return [dx / l, dz / l];
  };
  // A curve that leaves along the road and comes back along it, so you can take it at speed.
  const [ax, az, bx, bz] = [road[i * 2], road[i * 2 + 1], road[j * 2], road[j * 2 + 1]];
  const d = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2);
  const [cx, cz] = [(bx - ax) / d, (bz - az) / d];
  /** A direction of the road, turned part of the way towards the other end. */
  const lean = ([x, z]: [number, number], w: number): [number, number] => {
    const [px, pz] = [x * (1 - w) + cx * w, z * (1 - w) + cz * w];
    const l = Math.sqrt(px * px + pz * pz) + 1e-6;
    return [px / l, pz / l];
  };
  let path: Float32Array | null = null;
  let m = 0;
  const first = Math.floor(rng.next() * BENDS.length);
  for (let q = 0; q < BENDS.length && !path; q++) {
    const [w0, w1, pull] = BENDS[(first + q) % BENDS.length];
    const [u, v] = [lean(way(i), w0), lean(way(j), w1)];
    const fine: number[] = [];
    for (let k = 0; k <= 48; k++) {
      const t = k / 48;
      const [h1, h2, h3, h4] = [2 * t * t * t - 3 * t * t + 1, (t * t * t - 2 * t * t + t) * d * pull, -2 * t * t * t + 3 * t * t, (t * t * t - t * t) * d * pull];
      fine.push(h1 * ax + h2 * u[0] + h3 * bx + h4 * v[0], h1 * az + h2 * u[1] + h3 * bz + h4 * v[1]);
    }
    const p = spread(fine);
    m = p.length / 2;
    let ok = m >= 16 && (j - i) * STEP - m * STEP > 64;
    for (let k = 3; k < m - 3 && ok; k++) {
      ok = radiusAt(p, k) > 27 && Math.abs(p[k * 2]) < 484 && Math.abs(p[k * 2 + 1]) < 484;
      if (k > 10 && k < m - 10) ok &&= site.roadDist(p[k * 2], p[k * 2 + 1]) > rules.half + 11;
    }
    if (ok) path = Float32Array.from(p);
  }
  if (!path || others.some((o) => tooClose(o.path, path!) || (o.pit && crosses(o.pit, path!)))) return null;
  const line = path;
  const straight = (a: number, b: number, r: number): boolean => {
    for (let k = Math.max(3, a); k <= Math.min(m - 4, b); k++) if (radiusAt(line, k) < r) return false;
    return true;
  };

  // What is in the way?
  const g = new Float32Array(m);
  for (let k = 0; k < m; k++) g[k] = site.natural(line[k * 2], line[k * 2 + 1]);
  const runs: [number, number][] = [];
  for (let k = 0; k < m; k++) {
    if (g[k] > WET) continue;
    const last = runs[runs.length - 1];
    if (last && k - last[1] < 5) last[1] = k;
    else runs.push([k, k]);
  }
  if (runs.some(([a, b]) => a < 7 || b > m - 8)) return null;
  // Nothing in the way at all? Then put something there: a ravine nobody would think of crossing.
  let pit: Cut['pit'] = null;
  const highest = g.reduce((q, v, k) => Math.max(q, v - lerp(ry[i], ry[j], k / m)), 0);
  if (runs.length === 0 && m > 26 && highest < 13) {
    for (let tries = 0; tries < 22 && !pit; tries++) {
      const long = Math.round(tries % 3 === 0 ? rng.range(4, 6) : rng.range(13, 28));
      if (m - 24 - long < 1) continue;
      const a = 12 + Math.floor(rng.next() * (m - 24 - long));
      const b = a + long - 1;
      const mid = (a + b) >> 1;
      const wide = rng.range(26, 58);
      if (!straight(a - 5, b + 5, 110)) continue;
      const [x, z] = [line[mid * 2], line[mid * 2 + 1]];
      const [dx, dz] = [line[b * 2] - line[a * 2], line[b * 2 + 1] - line[a * 2 + 1]];
      const l = Math.sqrt(dx * dx + dz * dz);
      let ok = Math.abs(g[a - 2] - g[b + 2]) < 1.5 + long * 0.3;
      for (let t = -1; t <= 1 && ok; t += 0.25) for (const f of [-l / 2, 0, l / 2]) ok &&= site.roadDist(x + (dz / l) * wide * t + (dx / l) * f, z - (dx / l) * wide * t + (dz / l) * f) > rules.half + 16;
      if (!ok) continue;
      const hole: Cut['pit'] = [x, z, dx / l, dz / l, l + 1, wide];
      if (others.some((o) => crosses(hole, o.path))) continue;
      pit = hole;
      runs.push([a, b]);
    }
  }

  const cut: Cut = { kind: 'gully', from: i, to: j, path: line, y: new Float32Array(m), solid: new Float32Array(m).fill(1), wide: new Float32Array(m).fill(rules.trail), half: rules.trail, planks: [], pads: [], core: [0, m - 1], jumps: [], roof: null, pit, saves: null };
  const { y, solid, wide } = cut;
  for (let k = 0; k < m; k++) y[k] = Math.max(g[k], 3);
  const jumpAt = (k: number, pace?: number): Gap => {
    const dx = line[k * 2 + 2] - line[k * 2 - 2];
    const dz = line[k * 2 + 3] - line[k * 2 - 1];
    const l = Math.sqrt(dx * dx + dz * dz);
    return { x: line[k * 2], z: line[k * 2 + 1], dx: dx / l, dz: dz / l, at: k, length: 0, plain: true, pace };
  };

  // Follow the land, but smoothly, and never too steeply: whatever sticks out is cut away.
  const soften = (): void => {
    const s = y.slice();
    for (let k = 2; k < m - 2; k++) y[k] = (s[k - 2] + s[k - 1] + s[k] + s[k + 1] + s[k + 2]) / 5;
  };
  for (let pass = 0; pass < 5; pass++) soften();
  const [ya, yb] = [ry[i], ry[j]];
  for (let k = 0; k < m; k++) {
    const lo = Math.max(ya - GRADE * STEP * k, yb - GRADE * STEP * (m - 1 - k));
    const hi = Math.min(ya + GRADE * STEP * k, yb + GRADE * STEP * (m - 1 - k));
    if (lo > hi) return null;
    y[k] = clamp(y[k], lo, hi);
  }
  for (let k = 1; k < m; k++) y[k] = Math.min(y[k], y[k - 1] + GRADE * STEP);
  for (let k = m - 2; k >= 0; k--) y[k] = Math.min(y[k], y[k + 1] + GRADE * STEP);
  /** Shaves off every crest so sharp that it would throw you off just before you want to jump. */
  const shave = (): void => {
    for (let pass = 0; pass < 60; pass++) {
      let done = true;
      for (let k = 1; k < m - 1; k++) {
        const most = (y[k - 1] + y[k + 1]) / 2 + 0.2;
        if (solid[k] === 1 && solid[k - 1] === 1 && solid[k + 1] === 1 && y[k] > most + 0.01) (y[k] = most), (done = false);
      }
      if (done) break;
    }
  };
  for (let pass = 0; pass < 3; pass++) {
    soften();
    y[0] = ya;
    y[m - 1] = yb;
  }
  shave();
  /** Levels the ground on one side of a crossing, and lets it climb or fall gently from there. */
  const bank = (k: number, dir: number, h: number, flat: number): void => {
    for (let q = 0, i0 = k; i0 >= 0 && i0 < m; q++, i0 += dir) {
      const slack = Math.max(0, q - flat);
      const w = Math.min(slack * 0.16 + slack * slack * 0.09, slack * GRADE * STEP);
      y[i0] = clamp(y[i0], h - w, h + w);
    }
  };

  for (const [a, b] of runs) {
    const long = b - a + 1;
    let [p, q] = [y[a - 1], y[b + 1]];
    if (Math.min(p, q) < 1.6) return null;
    // Whichever bank is too high to jump to, or from, is cut down.
    q = Math.min(q, p + 0.8 + long * 0.09);
    p = Math.min(p, q + 1.5 + long * 0.22);
    bank(a - 1, -1, p, 8);
    bank(b + 1, 1, q, 5);
    if (Math.abs(y[0] - ya) > 0.05 || Math.abs(y[m - 1] - yb) > 0.05) return null;
    shave();
    const can: CutKind[] = [];
    const low = Math.max(p, q) < 5.4 && !pit;
    if (long <= 6 && straight(a - 9, b + 9, 150) && Math.abs(y[a - 1] - y[a - 5]) < 2.6) can.push('jump');
    if (long >= 4 && long <= 15 && straight(a - 4, b + 3, 105) && Math.min(p, q) > 3) can.push('log');
    const many = long >= 13 && long < 78 && straight(a - 3, b + 3, 92);
    if (many) can.push(low ? 'isles' : 'stacks');
    if (many && long < 48) can.push('ruin');
    if (can.length === 0) return null;
    const fresh = can.filter((c) => !used.has(c));
    const from = fresh.length ? fresh : can;
    const how = from[(site.taste + others.length) % from.length];
    cut.kind = how;
    if (how === 'log') {
      cut.planks.push({ from: a - 1, to: b + 1, look: 'log' });
      for (let k = a; k <= b; k++) {
        solid[k] = 0;
        y[k] = lerp(p, q, (k - a + 1) / (b - a + 2));
      }
      continue;
    }
    if (how === 'jump') {
      // The edge juts up a little, the way rock does. Nothing more than that gives it away.
      for (let k = a; k <= b; k++) {
        solid[k] = 0;
        y[k] = lerp(p, q, (k - a + 1) / (b - a + 2));
      }
      for (let k = 0; k < 4; k++) y[a - 1 - k] += 1.3 * (1 - k / 4);
      cut.jumps.push(jumpAt(a - 1));
      continue;
    }
    // As few as will do, or one more. No two the same size, and no two jumps quite as far.
    let count = 1;
    while (long > 4.8 * (count + 1) + 13 * count) count++;
    if (rng.next() < 0.4) count++;
    while (count > 1 && long < 4.4 * (count + 1) + 5 * count) count--;
    const hops = Array.from({ length: count + 1 }, () => rng.range(3.6, 5));
    const pads = Array.from({ length: count }, () => rng.range(0.1, 2.4));
    const spare = (long - hops.reduce((x, v) => x + v, 0) - 4.3 * count) / pads.reduce((x, v) => x + v, 0);
    if (count > 9 || spare < 0) return null;
    let at = a - 1;
    for (let c = 0; c <= count; c++) {
      const hop = hops[c];
      const pad = c < count ? 4.3 + pads[c] * spare : 0;
      const lip = Math.round(at);
      const next = c < count ? Math.round(at + hop) : b + 1;
      // Fast enough to reach the middle of the next one, and no faster.
      cut.jumps.push(jumpAt(lip, c < count ? (STEP * (next - lip + pad * 0.5) + 5) / 1.2 : undefined));
      for (let k = lip + 1; k < next; k++) solid[k] = 0;
      if (c === count) break;
      const end = Math.round(at + hop + pad);
      const t = (at + hop + pad / 2 - a) / long;
      const top = how === 'isles' ? rng.range(2, 3.4) : lerp(p, q, t) + rng.range(-0.8, 0.2);
      const fat = how === 'ruin' ? 3.4 : rng.range(1.6, 6.5) + pad * 0.3;
      for (let k = next; k <= end; k++) {
        const u = clamp((k - next + 0.5) / (end - next + 1), 0, 1);
        y[k] = Math.max(1.7, top);
        // Round, seen from above
        wide[k] = how === 'ruin' ? fat : 2.6 + fat * 2 * Math.sqrt(u * (1 - u));
        if (how === 'ruin') solid[k] = 0;
      }
      if (how === 'ruin') cut.planks.push({ from: next, to: end, look: 'ruin' });
      else cut.pads.push([next, end, Math.max(1.7, top)]);
      at += hop + pad;
    }
    for (let k = a; k <= b; k++) if (solid[k] === 0 && !cut.planks.some((w) => k >= w.from && k <= w.to)) y[k] = lerp(p, q, (k - a + 1) / (b - a + 2)) - 1;
  }
  let deep = 0;
  let tall = 0;
  for (let k = 5; k < m - 5; k++) {
    if (solid[k] === 0 || runs.some(([a, b]) => k >= a - 2 && k <= b + 2)) continue;
    deep = Math.max(deep, g[k] - y[k]);
    tall = Math.max(tall, y[k] - g[k]);
  }
  // Nobody has been building here.
  if (tall > 6) return null;
  if (runs.length > 0) cut.core = [runs[0][0] - 3, runs[runs.length - 1][1] + 3];
  else {
    // Long enough under a mountain for a roof?
    let from = 0;
    for (let k = 6; k < m - 6; k++) {
      if (g[k] - y[k] < 13.5) from = 0;
      else {
        from ||= k;
        if (!cut.roof || k - from > cut.roof[1] - cut.roof[0]) cut.roof = [from, k];
      }
    }
    if (cut.roof && (cut.roof[1] - cut.roof[0] < 6 || !straight(cut.roof[0], cut.roof[1], 60) || rng.next() < 0.25)) cut.roof = null;
    if (cut.roof) cut.kind = 'tunnel';
    else if (deep < 8) {
      if (ya - yb < 9) return null;
      // Well above where you are going: stay up, then fly.
      const k0 = Math.floor(m * rng.range(0.38, 0.56));
      const edge = Math.max(ya - 0.03 * STEP * k0, 0);
      let ok = straight(k0 - 4, Math.min(m - 5, k0 + 14), 90) && edge - y[k0 + 1] > 5 && edge - y[k0 + 1] < 18;
      for (let k = 0; k <= k0 && ok; k++) ok = Math.max(y[k], ya - 0.03 * STEP * k) - g[k] < 9;
      for (let k = k0 + 1; k < Math.min(m - 1, k0 + 12) && ok; k++) ok = y[k + 1] - y[k] < 0.8;
      if (!ok) return null;
      for (let k = 1; k <= k0; k++) y[k] = Math.max(y[k], ya - 0.03 * STEP * k);
      cut.kind = 'leap';
    }
  }
  // The same trick twice only once the others have had their turn.
  if (picky && used.has(cut.kind)) return null;
  if (pit) site.dig(...pit);
  return cut;
}

/** The road as somebody would ride it who takes this shortcut. */
export function rideAlong(road: Float32Array, gaps: Gap[], cut: Cut): Way {
  const m = cut.path.length / 2;
  const out = new Float32Array((cut.from + m + road.length / 2 - cut.to - 1) * 2);
  out.set(road.subarray(0, cut.from * 2), 0);
  out.set(cut.path, cut.from * 2);
  out.set(road.subarray((cut.to + 1) * 2), (cut.from + m) * 2);
  return {
    narrow: [cut.from - 2, cut.from + m + 1],
    road: out,
    gaps: [
      ...gaps.filter((g) => g.at < cut.from),
      ...cut.jumps.map((g) => ({ ...g, at: g.at + cut.from })),
      ...gaps.filter((g) => g.at > cut.to).map((g) => ({ ...g, at: g.at - cut.to - 1 + cut.from + m })),
    ],
  };
}

/** Places beside a path, the way `beside` works for the road. */
export function besidePath(path: Float32Array, k: number, lat: number): { x: number; z: number; yaw: number } {
  const n = path.length / 2;
  const [a, b] = [Math.max(0, k - 1), Math.min(n - 1, k + 1)];
  const yaw = heading(path[b * 2] - path[a * 2], path[b * 2 + 1] - path[a * 2 + 1]);
  return { x: path[k * 2] + dcos(yaw) * lat, z: path[k * 2 + 1] - dsin(yaw) * lat, yaw };
}
