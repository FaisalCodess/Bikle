import { noise2 } from './rng';

/** Corners of a ball of 80 faces, and which three of them make each face. */
export const BALL: [number, number, number][] = [];
export const FACES: [number, number, number][] = [];
{
  const t = 1.618033988749895;
  const add = (x: number, y: number, z: number): number => {
    const l = Math.sqrt(x * x + y * y + z * z);
    return BALL.push([x / l, y / l, z / l]) - 1;
  };
  for (const [x, y, z] of [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]) add(x, y, z);
  const halves = new Map<number, number>();
  const half = (a: number, b: number): number => {
    const key = Math.min(a, b) * 100 + Math.max(a, b);
    let i = halves.get(key);
    if (i === undefined) halves.set(key, (i = add(BALL[a][0] + BALL[b][0], BALL[a][1] + BALL[b][1], BALL[a][2] + BALL[b][2])));
    return i;
  };
  for (const [a, b, c] of [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]) {
    const [p, q, r] = [half(a, b), half(b, c), half(c, a)];
    FACES.push([a, p, r], [p, b, q], [r, q, c], [p, q, r]);
  }
}

/** The corners of a rough boulder round (0, 0, 0). `square` makes it more like a box. */
export function boulder(hx: number, hy: number, hz: number, seed: number, square: number): [number, number, number][] {
  return BALL.map(([a, b, d]) => {
    const box = 1 / Math.max(Math.abs(a), Math.abs(b), Math.abs(d));
    const k = (1 + (box - 1) * square) * (0.86 + noise2(a * 2.1 + seed * 7.3, b * 2.1 + d * 3.7, 77) * 0.26);
    return [a * k * hx, b * k * hy, d * k * hz];
  });
}
/** How square the rocks that lie about the country are. */
export const SQUARE = 0.68;
