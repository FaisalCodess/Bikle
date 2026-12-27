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
