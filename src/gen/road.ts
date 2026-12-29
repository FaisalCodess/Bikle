import { clamp, dcos, dsin, lerp } from '../sim/dmath';
import type { Rng } from '../sim/rng';
import type { Land, Rules } from './rules';
import type { Route } from './spec';

export const STEP = 4;

/** Farthest any road strays from the middle of the map, east-west or north-south. */
const REACH = 436;
/** Points added to the first and last straight, and how far out they may reach. */
const MORE = [6, 13];
const EDGE = 474;
type Corner = [number, number];

/**
 * The corners of a road, drawn the easy way up: it is turned to a random direction afterwards.
 * The first and last are its two ends.
 */
function corners(rng: Rng, rules: Rules, land: Land, route: Route): Corner[] {
  const out: Corner[] = [];
  /** A corner on a ring around the middle. */
  const ring = (a: number, rx: number, rz = rx): Corner => [dsin(a) * rx, dcos(a) * rz];
  switch (route) {
    case 'weave':
    case 'sweep': {
      // From one end of the island to the other, swinging from side to side.
      const big = route === 'sweep';
      const legs = big ? 2 : Math.round(rng.range((land.legs ?? rules.legs)[0], (land.legs ?? rules.legs)[1]));
      const wide = land.swing ?? 1;
      const [sx, gx] = [rng.range(-110, 110), rng.range(-110, 110)];
      let side = rng.next() < 0.5 ? -1 : 1;
      out.push([sx, -430], [sx, -325]);
      for (let i = 1; i <= legs; i++, side = -side) out.push([side * (big ? rng.range(210, 290) : Math.min(285, rng.range(rules.swing[0], rules.swing[1]) * wide)), lerp(-325, 325, i / (legs + 1)) + rng.range(-14, 14)]);
      out.push([gx, 325], [gx, 442]);
      break;
    }
    case 'wander': {
      // Wherever it likes, as long as it stays on the island.
      let a = rng.range(-0.5, 0.5);
      let [x, z] = [rng.range(-200, 200), -400];
      out.push([x, z]);
      const count = 6 + Math.floor(rng.next() * 3);
      for (let i = 0; i < count; i++) {
        const l = i === 0 || i === count - 1 ? 135 : rng.range(150, 270);
        let best: Corner = [x, z];
        let turn = 0;
        let cost = 1e9;
        for (let k = 0; k < 7; k++) {
          const t = i === 0 ? 0 : (rng.next() < 0.5 ? -1 : 1) * rng.range(0.55, 1.75);
          const [px, pz] = [x + dsin(a + t) * l, z + dcos(a + t) * l];
          let c = Math.max(0, Math.abs(px) - 340) + Math.max(0, Math.abs(pz) - 370) + rng.next() * 30;
          for (let q = 0; q < out.length - 1; q++) c += Math.max(0, 190 - Math.sqrt((out[q][0] - px) ** 2 + (out[q][1] - pz) ** 2));
          if (c < cost) (cost = c), (best = [px, pz]), (turn = t);
        }
        a += turn;
        [x, z] = best;
        out.push(best);
      }
      break;
    }
    case 'loop': {
      // Nearly all the way round, so the goal is just across the bay from the start.
      const [rx, rz] = [rng.range(255, 345), rng.range(255, 345)];
      const all = rng.range(4.75, 5.25);
      const count = 6 + Math.floor(rng.next() * 3);
      // Sometimes a plain ring, more often one with deep folds in it.
      const folded = rng.next() < 0.7;
      for (let i = 0; i <= count; i++) {
        const k = i < 2 || i > count - 2 ? 1 : !folded ? rng.range(0.7, 1.1) : i % 2 ? rng.range(1, 1.14) : rng.range(0.42, 0.66);
        out.push(ring((i / count) * all, rx * k, rz * k));
      }
      break;
    }
    case 'horseshoe': {
      // Up one side of an inlet, down the other.
      const gap = rng.range(135, 185);
      const top = rng.range(250, 340);
      const wob = (): number => rng.range(-10, 95);
      const down: Corner[] = [];
      out.push([-gap, -400], [-gap, -285]);
      down.push([gap, -400], [gap, -285]);
      const bends = 1 + Math.floor(rng.next() * 2);
      for (let i = 1; i <= bends; i++) {
        const z = lerp(-285, top - 90, i / (bends + 1));
        out.push([-gap - (i % 2 ? wob() + 30 : 0), z + rng.range(-20, 20)]);
        down.push([gap + (i % 2 ? wob() + 30 : 0), z + rng.range(-20, 20)]);
      }
      out.push([-gap - 20, top - 60], [rng.range(-40, 40), top + 60], [gap + 20, top - 60]);
      out.push(...down.reverse());
      break;
    }
    case 'spiral':
    case 'unwind': {
      // Round and round towards the middle, or out of it.
      const all = rng.range(8.2, 9.4);
      const [r0, r1] = [rng.range(345, 385), rng.range(70, 92)];
      const step = rng.range(0.82, 0.96);
      for (let a = 0, i = 0; ; i++) {
        const t = Math.min(1, a / all);
        const r = lerp(r0, r1, t) * (i < 2 ? 1 : rng.range(0.95, 1.05));
        out.push(ring(a, r));
        if (t >= 1) break;
        // Fewer corners where the ring is tight, so every leg has room to bend.
        a = Math.min(all, a + Math.max(step, 128 / r));
        if (all - a < 0.7) a = all;
      }
      if (route === 'unwind') out.reverse();
      break;
    }
    case 'switchback': {
      // Hairpins up a hillside.
      const legs = 4 + Math.floor(rng.next() * 2);
      const gap = rng.range(118, 138);
      let side = 1;
      for (let i = 0; i < legs; i++, side = -side) {
        const z = (i - (legs - 1) / 2) * gap;
        const [a, b] = [rng.range(135, 215), rng.range(135, 215)];
        const lean = rng.range(-12, 12);
        out.push([-side * (i === 0 ? 260 : a), z - lean], [side * (i === legs - 1 ? 260 : b), z + lean]);
      }
      break;
    }
  }
  return out;
}

/** The road, as evenly spaced points. Returns null if this throw of the dice doesn't work. */
export function layRoad(rng: Rng, rules: Rules, land: Land, route: Route): Float32Array | null {
  for (let tries = 0; tries < 40; tries++) {
    const road = bend(corners(rng, rules, land, route), rng, land, route);
    if (road) return road;
  }
  return null;
}

function bend(points: Corner[], rng: Rng, land: Land, route: Route): Float32Array | null {
  // Any way up, and either way round.
  const turn = rng.range(0, 6.283185307179586);
  const flip = rng.next() < 0.5 ? -1 : 1;
  const [c0, s0] = [dcos(turn), dsin(turn)];
  const at = points.map(([x, z]): Corner => [x * flip * c0 + z * s0, z * c0 - x * flip * s0]);
  const [x0, x1] = [Math.min(...at.map((p) => p[0])), Math.max(...at.map((p) => p[0]))];
  const [z0, z1] = [Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[1]))];
  if (x1 - x0 > REACH * 2 || z1 - z0 > REACH * 2) return null;
  // In the middle, give or take what room there is.
  const mx = (x0 + x1) / 2 + rng.range(-1, 1) * Math.min(50, REACH - (x1 - x0) / 2);
  const mz = (z0 + z1) / 2 + rng.range(-1, 1) * Math.min(50, REACH - (z1 - z0) / 2);
  for (const p of at) (p[0] -= mx), (p[1] -= mz);

  const way: Corner[] = [at[0], at[1]];
  for (let i = 2; i < at.length; i++) {
    // A slight kink halfway, so no leg is ruler-straight.
    const p = at[i];
    const q = at[i - 1];
    if (Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) < 60) return null;
    if (i < at.length - 1) {
      const off = rng.range(-0.09, 0.09);
      way.push([(p[0] + q[0]) / 2 - (p[1] - q[1]) * off, (p[1] + q[1]) / 2 + (p[0] - q[0]) * off]);
    }
    way.push(p);
  }

  // Straights joined by true arcs, each as wide as its neighbours leave room for (up to a limit).
  const fine: number[] = [way[0][0], way[0][1]];
  for (let i = 1; i < way.length - 1; i++) {
    const [a, b, c] = [way[i - 1], way[i], way[i + 1]];
    const l0 = Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);
    const l1 = Math.sqrt((c[0] - b[0]) ** 2 + (c[1] - b[1]) ** 2);
    const u = [(a[0] - b[0]) / l0, (a[1] - b[1]) / l0];
    const v = [(c[0] - b[0]) / l1, (c[1] - b[1]) / l1];
    const cos = clamp(u[0] * v[0] + u[1] * v[1], -0.99999, 0.99999); // of the inside angle
    const tan = Math.sqrt((1 + cos) / (1 - cos)); // cot(inside / 2)
    // Real corners get most of each leg; the slight kinks share what is left.
    const kink = i % 2 === 0 || tan < 0.2;
    const r = Math.min((Math.min(l0, l1) * (kink ? 0.17 : 0.8)) / tan, kink ? 420 : route === 'sweep' ? rng.range(70, 135) : rng.range(44, 82));
    if (r < 30) return null;
    const t = r * tan;
    const p0 = [b[0] + u[0] * t, b[1] + u[1] * t];
    const p1 = [b[0] + v[0] * t, b[1] + v[1] * t];
    // The arc, as a weighted (rational) curve: exact, and no trigonometry.
    const w = Math.sqrt((1 - cos) / 2);
    for (let k = 0; k <= 20; k++) {
      const q = k / 20;
      const [e, f, g] = [(1 - q) * (1 - q), 2 * q * (1 - q) * w, q * q];
      const d = e + f + g;
      fine.push((p0[0] * e + b[0] * f + p1[0] * g) / d, (p0[1] * e + b[1] * f + p1[1] * g) / d);
    }
  }
  fine.push(way[way.length - 1][0], way[way.length - 1][1]);
  let pts = spread(fine);
  // Ease in and out of the arcs a little.
  let n = pts.length / 2;
  for (let pass = 0; pass < 10; pass++) {
    const next = pts.slice();
    for (let i = 4; i < n - 4; i++) for (const m of [0, 1]) next[i * 2 + m] = pts[i * 2 + m] * 0.5 + (pts[i * 2 - 2 + m] + pts[i * 2 + 2 + m]) * 0.25;
    pts = next;
  }
  // Straight on at both ends: room for something to start from, and something to end on.
  const [e, f] = [pts.length - 2, pts.length - 4];
  const [ax, az] = [pts[0] - pts[2], pts[1] - pts[3]];
  const [bx, bz] = [pts[e] - pts[f], pts[e + 1] - pts[f + 1]];
  const long: number[] = [];
  for (let k = MORE[0]; k > 0; k--) long.push(pts[0] + ax * k, pts[1] + az * k);
  const [zx, zz] = [pts[e], pts[e + 1]];
  long.push(...pts);
  for (let k = 1; k <= MORE[1]; k++) long.push(zx + bx * k, zz + bz * k);
  pts = long;
  n = pts.length / 2;
  for (const i of [0, n - 1]) if (Math.abs(pts[i * 2]) > EDGE || Math.abs(pts[i * 2 + 1]) > EDGE) return null;
  // Stretches must keep their distance, or there is nothing between them to cut across.
  for (let i = 0; i < n; i += 3) {
    for (let j = i + 50; j < n; j += 3) {
      const dx = pts[i * 2] - pts[j * 2];
      const dz = pts[i * 2 + 1] - pts[j * 2 + 1];
      if (dx * dx + dz * dz < land.apart * land.apart) return null;
    }
  }
  return n < 230 || n > 540 ? null : Float32Array.from(pts);
}

export function spread(pts: number[]): number[] {
  const out = [pts[0], pts[1]];
  let left = STEP;
  for (let i = 2; i < pts.length; i += 2) {
    let x = pts[i - 2];
    let z = pts[i - 1];
    for (;;) {
      const dx = pts[i] - x;
      const dz = pts[i + 1] - z;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l < left) {
        left -= l;
        break;
      }
      x += (dx / l) * left;
      z += (dz / l) * left;
      out.push(x, z);
      left = STEP;
    }
  }
  return out;
}

/** Corner radius at a road point, from the points three either side. */
export function radiusAt(p: ArrayLike<number>, i: number): number {
  const k = 3;
  const n = p.length / 2;
  const a = clamp(i, k, n - 1 - k) * 2;
  const [ax, az, bx, bz, cx, cz] = [p[a - k * 2], p[a - k * 2 + 1], p[a], p[a + 1], p[a + k * 2], p[a + k * 2 + 1]];
  const area = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
  const l = Math.sqrt(((bx - ax) ** 2 + (bz - az) ** 2) * ((cx - bx) ** 2 + (cz - bz) ** 2) * ((cx - ax) ** 2 + (cz - az) ** 2));
  return area < 1e-6 ? 1e6 : l / (2 * area);
}

/** Compass heading of a direction: 0 faces +Z, positive turns towards +X. Identical in every browser. */
export function heading(dx: number, dz: number): number {
  const a = Math.abs(dx);
  const b = Math.abs(dz);
  const hi = Math.max(a, b);
  if (hi === 0) return 0;
  // Two Newton steps on sin(h - atan) from a rough start are exact enough and use only plain arithmetic.
  const r = Math.min(a, b) / hi;
  let t = r * (0.7853981633974483 + 0.273 * (1 - r));
  for (let i = 0; i < 2; i++) t -= dsin(t) * hi - dcos(t) * Math.min(a, b) === 0 ? 0 : (dsin(t) * hi - dcos(t) * Math.min(a, b)) / (dcos(t) * hi + dsin(t) * Math.min(a, b));
  if (a > b) t = 1.5707963267948966 - t;
  if (dz < 0) t = 3.141592653589793 - t;
  return dx < 0 ? -t : t;
}
