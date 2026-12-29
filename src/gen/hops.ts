import { clamp, dcos, dsin, lerp, smooth01 } from '../sim/dmath';
import { noise2, type Rng } from '../sim/rng';
import { FIRST, LAST } from './ends';
import type { Gap } from './map';
import { radiusAt, STEP } from './road';
import type { Rules } from './rules';

export interface Hops {
  jumps: Gap[];
  /** Per road point: 0 over the sea, and how much narrower than a road the land is. */
  solid: Float32Array;
  shelf: Float32Array;
}

interface Site {
  rng: Rng;
  rules: Rules;
  road: Float32Array;
  ry: Float32Array;
  ns: number;
  tall: boolean;
  hard: boolean;
  roadDist(x: number, z: number): number;
  shape(x: number, z: number, r: number, to: (x: number, z: number, h: number) => number): void;
}

/**
 * An island group without a road. One chain of islands is laid along where a road would have gone, every jump of it
 * one the robot can make. Then dozens more are scattered in between, close enough to jump to: the quick way is over those.
 */
export function stepStones(site: Site): Hops | null {
  const { rng, rules, road, ry, ns, tall, hard, roadDist, shape } = site;
  const n = road.length / 2;
  const height = (x: number, z: number): number => (tall ? 15 + (noise2(x / 130, z / 130, ns + 50) - 0.5) * 16 : 4.2 + (noise2(x / 120, z / 120, ns + 50) - 0.35) * 7);
  const isle = (x: number, z: number, r: number, top: number): void => {
    const soft = tall ? 2.6 + r * 0.06 : 4 + r * 0.22;
    shape(x, z, r + 9, (px, pz, h) => {
      const d = Math.sqrt((px - x) ** 2 + (pz - z) ** 2) + (noise2(px / 10, pz / 10, ns + 51) - 0.5) * r * 0.75;
      return Math.max(h, lerp(-6, top + (noise2(px / 13, pz / 13, ns + 52) - 0.5) * 1.5, smooth01((r - d) / soft + 0.45)));
    });
  };
  const solid = new Float32Array(n + 1).fill(1);
  const shelf = new Float32Array(n + 1);
  const jumps: Gap[] = [];
  /** Circles of land so far. */
  const land: [number, number, number][] = [];
  const strip = (from: number, to: number, top: (i: number) => number, r: (u: number) => number): void => {
    for (let i = from; i <= to; i++) {
      const wide = r((i - from + 0.5) / (to - from + 1));
      isle(road[i * 2], road[i * 2 + 1], wide, top(i));
      if ((i - from) % 2 === 0) land.push([road[i * 2], road[i * 2 + 1], wide]);
    }
  };

  let level = height(road[FIRST * 2], road[FIRST * 2 + 1]);
  for (let i = 0; i <= FIRST; i++) ry[i] = level;
  strip(0, FIRST, () => level, () => rules.half + 12);
  let lip = FIRST;
  const last = n - LAST;
  for (;;) {
    const hop = Math.round(hard ? rng.range(4, 5.9) : rng.range(3.6, 5.2));
    const next = lip + hop;
    let long = Math.round(rng.next() < 0.7 ? rng.range(3.6, 5.5) : rng.range(6, 11));
    // Never take off in a bend.
    const bent = (l: number, r: number): boolean => [0, 1, 3, 5].some((k) => radiusAt(road, next + l + k) < r);
    const least = long;
    while (long < 30 && bent(long, 105)) long++;
    // A bend without an end: anywhere it isn't too tight, then.
    if (long === 30) for (long = least; long < 30 && bent(long, 64); ) long++;
    if (long === 30) return null;
    const goal = next + long + 9 > last;
    const [dx, dz] = [road[lip * 2 + 2] - road[lip * 2 - 2], road[lip * 2 + 3] - road[lip * 2 - 1]];
    const l = Math.sqrt(dx * dx + dz * dz);
    jumps.push({ x: road[lip * 2], z: road[lip * 2 + 1], dx: dx / l, dz: dz / l, at: lip, length: 0, plain: true, pace: goal ? undefined : Math.min(36, (STEP * (hop + long * 0.45) + 5) / 1.2) });
    for (let i = lip + 1; i < next; i++) (solid[i] = 0), (ry[i] = level - 1);
    if (goal) {
      const y0 = clamp(height(road[last * 2], road[last * 2 + 1]), level - 2, level + 1.5);
      for (let i = next; i < n; i++) ry[i] = y0;
      strip(next, n - 1, () => y0, () => rules.half + 13);
      break;
    }
    level = clamp(height(road[next * 2], road[next * 2 + 1]) + rng.range(-1, 1), level - 2, level + 1.4);
    const top = level;
    for (let i = next; i <= next + long; i++) {
      const u = (i - next + 0.5) / (long + 1);
      ry[i] = top;
      shelf[i] = lerp(3.5 - rules.half, 0.5, Math.sqrt(4 * u * (1 - u)));
    }
    const fat = rng.range(1, 9);
    strip(next, next + long, () => top, (u) => 5 + fat * Math.sqrt(4 * u * (1 - u)));
    lip = next + long;
  }

  // No two the same: most get a lobe or two, out to one side, so that nothing lies in a row.
  const toGap = (x: number, z: number): number => {
    let best = 1e18;
    for (let i = 0; i < n; i++) if (solid[i] === 0) best = Math.min(best, (road[i * 2] - x) ** 2 + (road[i * 2 + 1] - z) ** 2);
    return Math.sqrt(best);
  };
  /** Metres to the run-up or the run-out. */
  const ends = (x: number, z: number): number => {
    let best = 1e18;
    for (let i = 0; i < n; i++) if (i < FIRST || i > last) best = Math.min(best, (road[i * 2] - x) ** 2 + (road[i * 2 + 1] - z) ** 2);
    return Math.sqrt(best);
  };
  for (let i = FIRST; i < last; i += 1 + Math.floor(rng.next() * 4)) {
    if (solid[i] === 0) continue;
    const [r, a, off] = [rng.range(5, 19), rng.range(0, 6.283185307179586), rng.range(5, 26)];
    const [x, z] = [road[i * 2] + dsin(a) * off, road[i * 2 + 1] + dcos(a) * off];
    if (toGap(x, z) < r + 3 || Math.abs(x) > 462 || Math.abs(z) > 462) continue;
    isle(x, z, r, ry[i] + rng.range(-1.2, 0.2));
    land.push([x, z, r]);
  }

  // The rest of them, all over the sea in drifts, with open water in between: many specks, a few big ones.
  let [x0, x1, z0, z1] = [1e9, -1e9, 1e9, -1e9];
  for (let i = 0; i < n; i++) (x0 = Math.min(x0, road[i * 2])), (x1 = Math.max(x1, road[i * 2])), (z0 = Math.min(z0, road[i * 2 + 1])), (z1 = Math.max(z1, road[i * 2 + 1]));
  const [mx, mz, ax, az] = [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2 + 105, (z1 - z0) / 2 + 105];
  const thick = rng.range(0.3, 0.42);
  for (let tries = 0, made = 0; tries < 5200 && made < 260; tries++) {
    const [x, z] = [mx + rng.range(-ax, ax), mz + rng.range(-az, az)];
    // Specks come last, in between the big ones.
    const small = tries > 1700;
    const u = rng.next();
    const r = small ? rng.range(4.5, 8) : 8 + 17 * u * u;
    const apart = rng.range(6, 17);
    const out = Math.sqrt(((x - mx) / ax) ** 2 + ((z - mz) / az) ** 2) + (noise2(x / 80, z / 80, ns + 54) - 0.5) * 0.7;
    if (out > 0.95 || Math.abs(x) > 462 || Math.abs(z) > 462 || noise2(x / 62, z / 62, ns + 53) < (small ? thick + 0.12 : thick)) continue;
    if (toGap(x, z) < r + 5 || roadDist(x, z) < 7 || ends(x, z) < r + rules.half + 14) continue;
    if (land.some((c) => (c[0] - x) ** 2 + (c[1] - z) ** 2 < (c[2] + r + apart) ** 2)) continue;
    const top = Math.max(2.8, height(x, z) + rng.range(-1.5, 1));
    isle(x, z, r, top);
    land.push([x, z, r]);
    made++;
    // Long ones, crooked ones
    let [qx, qz, turn] = [x, z, rng.range(0, 6.283185307179586)];
    for (let k = small ? 0 : Math.floor(rng.next() * 5); k > 0; k--) {
      turn += rng.range(-0.7, 0.7);
      const q = r * rng.range(0.6, 1);
      (qx += dsin(turn) * r * 0.95), (qz += dcos(turn) * r * 0.95);
      if (Math.abs(qx) > 462 || Math.abs(qz) > 462 || toGap(qx, qz) < q + 5 || ends(qx, qz) < q + rules.half + 14) break;
      isle(qx, qz, q, top + rng.range(-0.6, 0.6));
      land.push([qx, qz, q]);
    }
  }
  return { jumps, solid, shelf };
}
