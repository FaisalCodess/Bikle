/**
 * Deterministic math. Math.sin/cos/exp may differ between browsers, so anything that
 * can change a run's outcome uses these instead (only + - * / floor sqrt, which are exact).
 */
const TAU = 6.283185307179586;
const PI = 3.141592653589793;
const HALF_PI = 1.5707963267948966;

export function dsin(x: number): number {
  x -= Math.floor(x / TAU + 0.5) * TAU;
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 - x2 / 39916800)))));
}

export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smooth01(t: number): number {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Piecewise linear lookup. `curve` is [x0, y0, x1, y1, ...] with rising x. */
export function sampleCurve(curve: readonly number[], x: number): number {
  const n = curve.length;
  if (x <= curve[0]) return curve[1];
  for (let i = 2; i < n; i += 2) {
    if (x <= curve[i]) {
      const t = (x - curve[i - 2]) / (curve[i] - curve[i - 2]);
      return curve[i - 1] + (curve[i + 1] - curve[i - 1]) * t;
    }
  }
  return curve[n - 1];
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

export const datan2 = (y: number, x: number): number => heading(y, x);
export const dasin = (s: number): number => heading(s, Math.sqrt(Math.max(0, 1 - s * s)));

const LN2 = 0.6931471805599453;
/** `x` to the power `p`, for x of zero or more. */
export function dpow(x: number, p: number): number {
  if (x <= 0) return 0;
  let k = 0;
  while (x > 1.4142135623730951) (x /= 2), k++;
  while (x < 0.7071067811865476) (x *= 2), k--;
  const t = (x - 1) / (x + 1);
  const t2 = t * t;
  const ln = 2 * t * (1 + t2 * (1 / 3 + t2 * (1 / 5 + t2 * (1 / 7 + t2 * (1 / 9 + t2 * (1 / 11 + t2 / 13)))))) + k * LN2;
  const y = p * ln;
  let n = Math.floor(y / LN2 + 0.5);
  const r = y - n * LN2;
  let e = 1;
  for (let i = 12; i > 0; i--) e = 1 + (e * r) / i;
  for (; n > 0; n--) e *= 2;
  for (; n < 0; n++) e /= 2;
  return e;
}
