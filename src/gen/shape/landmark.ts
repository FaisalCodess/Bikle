import { dcos, dsin } from '../../sim/dmath';
import { noise2 } from '../../sim/rng';
import type { P3, Shapes } from './shapes';

const PI = 3.141592653589793;

/** A bent tube as a row of solid wedges, `arc` of a full ring. `to` moves each corner to where it belongs. */
function tube(m: Shapes, R: number, r: number, round: number, along: number, arc: number, to: (x: number, y: number, z: number) => P3): void {
  const cut = (i: number): P3[] => Array.from({ length: round }, (_, k) => {
    const [u, v] = [(i / along) * arc, (k / round) * PI * 2];
    const q = R + r * dcos(v);
    return to(q * dcos(u), q * dsin(u), r * dsin(v));
  });
  for (let i = 0; i < along; i++) m.hull([...cut(i), ...cut(i + 1)]);
}

const GOLDEN = 1.618033988749895;
const TWELVE: P3[] = [-1, 1].flatMap((a) => [-1, 1].flatMap((b): P3[] => [[-1, a, b], [1, a, b], [0, a / GOLDEN, b * GOLDEN], [a / GOLDEN, b * GOLDEN, 0], [a * GOLDEN, 0, b / GOLDEN]]));
/** A ball of twelve faces, turned about x and then y. */
function boulder12(m: Shapes, x: number, y: number, z: number, r: number, ax = 0, ay = 0): void {
  const [cx, sx, cy, sy] = [dcos(ax), dsin(ax), dcos(ay), dsin(ay)];
  m.hull(TWELVE.map((p) => {
    const [a, b, c] = p.map((v) => (v * r) / 1.7320508075688772);
    const [q, w] = [b * cx - c * sx, b * sx + c * cx];
    return [x + a * cy + w * sy, y + q, z - a * sy + w * cy];
  }));
}

/** What you hit of the giant beside the goal. `landmarkGeometry` in the renderer draws it, with the same measures. */
export function landmarkSolids(m: Shapes, l: { x: number; y: number; z: number; yaw: number; kind: number }): void {
  m.hard().frame(l.x, l.y - 2, l.z, l.yaw);
  if (l.kind === 0) {
    const R = 21;
    const Y = 17;
    const to = (x: number, y: number, z: number): P3 => [x, y + Y, z];
    tube(m, R, 3.6, 7, 28, PI * 2, to);
    tube(m, R - 4.4, 1, 5, 28, PI * 2, to);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * PI * 2;
      m.box(-dsin(a) * (R + 3.3), Y + dcos(a) * (R + 3.3), 0, 2.2, 2, 7.4, 0, 0, a);
    }
    for (let i = 0; i < 6; i++) m.box(0, Y, 0, 0.9, (R - 4.4) * 2, 0.9, 0, 0, (i / 6) * PI);
    m.hull([-2.5, 2.5].flatMap((z) => Array.from({ length: 10 }, (_, i): P3 => [dsin((i / 10) * PI * 2) * 3, Y - dcos((i / 10) * PI * 2) * 3, z])));
  } else if (l.kind === 1) {
    m.cyl(0, -1, 0, 10.5, 9, 5, 8).cyl(0, 4, 0, 7.5, 6.5, 3, 8);
    const stem = [[5, 7], [5.4, 8], [2, 10.5], [1.6, 15], [3.2, 17.5], [9, 21]];
    for (let i = 0; i < 5; i++) m.cyl(0, stem[i][1], 0, stem[i][0], stem[i + 1][0], stem[i + 1][1] - stem[i][1], 12);
    // The bowl is hollow: a floor, and a wall round it
    for (let i = 0; i < 12; i++) {
      const turn = (list: number[][]): P3[] => [i, i + 1].flatMap((k) => list.map(([r, y]): P3 => [dsin((k / 12) * PI * 2) * r, y, dcos((k / 12) * PI * 2) * r]));
      m.hull([[0, 21, 0], [0, 23, 0], ...turn([[9, 21], [12.4, 28], [10.6, 28]])]);
      m.hull(turn([[12.4, 28], [13.6, 38], [12.35, 38], [10.6, 28]]));
      m.hull(turn([[13.6, 38], [14.8, 39], [14.4, 40.2], [12.6, 39.4], [12.35, 38]]));
    }
    const [c, s] = [dcos(-PI * 0.55), dsin(-PI * 0.55)];
    for (const e of [-1, 1]) tube(m, 6.6, 1.2, 6, 14, PI * 1.1, (x, y, z) => [e * (x * c - y * s) + e * 13, x * s + y * c + 30, z]);
  } else if (l.kind === 2) {
    const [c, s] = [dcos(-0.2), dsin(-0.2)];
    const cut = (list: number[][]): void => void m.hull([-1.7, 1.7].flatMap((z) => list.map(([x, y]): P3 => [x * c - y * s, x * s + y * c, z])));
    cut([[-2.4, -8], [-3, 27], [3, 27], [2.4, -8]]);
    for (const e of [-1, 1]) {
      cut([[0, 27], [0, 34], [e * 3.6, 36.5], [e * 8, 32], [e * 3, 27]]);
      cut([[e * 8, 32], [e * 8, 40], [e * 3.6, 45], [e * 3.6, 36.5]]);
    }
    m.box(-15 * s, 15 * c, 0, 2.4, 20, 4, 0, 0, -0.2);
    for (let i = 0; i < 7; i++) boulder12(m, dcos(i * 0.9) * 5.5, 0, dsin(i * 0.9) * 5.5, 2.6 + (i % 3));
  } else {
    for (let i = 0; i <= 15; i++) {
      const a = (i / 15) * PI;
      boulder12(m, dcos(a) * 19, dsin(a) * 31 + 1, dsin(i * 1.9) * 1.6, 6.2 + Math.abs(dcos(a)) * 3.5 + noise2(i * 0.9, 3, 4) * 2.4, i * 1.3, i * 0.8);
    }
    m.cyl(0, 35.5, 0, 0.35, 0.35, 15, 5);
  }
}
