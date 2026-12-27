import { clamp, dcos, dsin, lerp } from '../sim/dmath';
import type { Rng } from '../sim/rng';
import type { Land, Rules } from './rules';

export const STEP = 4;

/** Winding road from the south coast to the north coast, as evenly spaced points. */
export function layRoad(rng: Rng, rules: Rules, land: Land): Float32Array | null {
  const legs = Math.round(rng.range((land.legs ?? rules.legs)[0], (land.legs ?? rules.legs)[1]));
  const wide = land.swing ?? 1;
  const sx = rng.range(-110, 110);
  const gx = rng.range(-110, 110);
  let side = rng.next() < 0.5 ? -1 : 1;
  const way: [number, number][] = [[sx, -430], [sx, -330]];
  for (let i = 1; i <= legs + 1; i++) {
    const p: [number, number] = i > legs ? [gx, 335] : [side * Math.min(285, rng.range(rules.swing[0], rules.swing[1]) * wide), lerp(-335, 335, i / (legs + 1)) + rng.range(-14, 14)];
    // A slight kink halfway, so no leg is ruler-straight.
    const q = way[way.length - 1];
    const len = Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2);
    const off = rng.range(-0.09, 0.09);
    way.push([(p[0] + q[0]) / 2 - (p[1] - q[1]) * off, (p[1] + q[1]) / 2 + (p[0] - q[0]) * off]);
    if (len < 60) return null;
    way.push(p);
    side = -side;
  }
  way.push([gx, 450]);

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
    const r = Math.min((Math.min(l0, l1) * (kink ? 0.17 : 0.8)) / tan, kink ? 420 : rng.range(44, 82));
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
  fine.push(gx, 450);
  let pts = spread(fine);
  // Ease in and out of the arcs a little.
  const n = pts.length / 2;
  for (let pass = 0; pass < 10; pass++) {
    const next = pts.slice();
    for (let i = 4; i < n - 4; i++) for (const m of [0, 1]) next[i * 2 + m] = pts[i * 2 + m] * 0.5 + (pts[i * 2 - 2 + m] + pts[i * 2 + 2 + m]) * 0.25;
    pts = next;
  }
  // Stretches must keep their distance, or there is nothing between them to cut across.
  for (let i = 0; i < n; i += 3) {
    for (let j = i + 50; j < n; j += 3) {
      const dx = pts[i * 2] - pts[j * 2];
      const dz = pts[i * 2 + 1] - pts[j * 2 + 1];
      if (dx * dx + dz * dz < land.apart * land.apart) return null;
    }
  }
  return Float32Array.from(pts);
}

function spread(pts: number[]): number[] {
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
