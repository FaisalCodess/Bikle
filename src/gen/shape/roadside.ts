import { dcos, dsin } from '../../sim/dmath';
import type { Obstacle } from '../../sim/world';
import type { MapData } from '../map';
import type { Shapes } from './shapes';

const BONE = '#fff3dc';
const INK = '#2c2433';
const ORANGE = '#ff6a2b';

/** The finish. Its outside is exactly what counts: `goal.half` and `goal.high`. */
export function drawArch(m: Shapes, { goal, ends }: MapData): void {
  const big = ends.goal === 'gate';
  const thick = big ? 1.6 : 0.8;
  const [half, high] = [goal.half - thick / 2, goal.high / 1.13];
  m.hard().frame(goal.x, goal.y, goal.z, goal.heading);
  for (const s of [-1, 1]) m.block(s * half, (high * 5) / 12, 0, thick, (high * 7) / 6, thick);
  m.block(0, high * 1.05, 0, half * 2, high * 0.16, thick * 0.75).soft();
  for (const s of [-1, 1]) for (let k = -1; k < 6; k++) m.paint(k % 2 ? BONE : ORANGE, 0.03).box(s * half, ((k + 0.5) * high) / 6, 0, thick, high / 6, thick);
  for (let k = -6; k <= 6; k++) m.paint(k % 2 ? BONE : ORANGE, 0.03).box((k * half) / 6.5, high * 1.05, 0, half / 6.4, high * 0.16, thick * 0.75);
  // A chequered banner under the arch: cloth, so a high jump takes it along
  for (let k = -10; k <= 10; k++) for (let r = 0; r < 2; r++) m.paint((k + r) % 2 ? BONE : INK, 0.03).box((k * half) / 10.8, high - 1.6 - r * 0.95, 0, half / 10.8, 0.95, big ? 0.5 : 0.3);
}

/** Chequered flags on poles at the start, where there is ground to put them in. */
export function drawStart(m: Shapes, { spawn, ends, roadHalf }: MapData, ground: (x: number, z: number) => number): void {
  if (ends.start === 'barn' || ends.start === 'ship') return;
  const deck = ends.decks[0]?.from <= 6;
  for (const s of [-1, 1]) {
    const a = s * (roadHalf + (deck ? 1.1 : 1.6));
    const [c, q] = [dcos(spawn.heading), dsin(spawn.heading)];
    const y = deck ? (spawn.y ?? 0) : ground(spawn.x + c * a + q * 3, spawn.z - q * a + c * 3);
    m.hard().frame(spawn.x, y, spawn.z, spawn.heading).block(a, 2.5, 3, 0.2, 6, 0.2).soft();
    for (let k = 0; k < 6; k++) m.paint(k % 2 ? BONE : ORANGE, 0.03).box(a, k, 3, 0.2, 1.05, 0.2);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) m.paint((i + j) % 2 ? BONE : INK, 0.03).box(a + s * (0.34 + i * 0.42), 5.2 - j * 0.42, 3, 0.42, 0.42, 0.06);
  }
}

/** What holds a big ramp up. The ones the road needs have pennants. The others you have to notice yourself. */
export function drawRampLegs(m: Shapes, o: Obstacle, gaps: MapData['gaps']): void {
  const [up, run] = [dsin(-o.pitch), dcos(o.pitch)];
  m.hard().frame(o.x, o.y, o.z, o.yaw);
  const marked = gaps.some((g) => !g.plain && (g.x - o.x) * (g.x - o.x) + (g.z - o.z) * (g.z - o.z) < 150);
  for (const s of [1, -1]) {
    m.paint('#80563d', 0.05);
    for (const f of [o.hz - 0.4, 0]) m.box(s * (o.hx - 0.4), f * up - 3.7, f * run, 0.35, 7, 0.35);
    if (!marked) continue;
    m.paint(BONE, 0.02).box(s * (o.hx + 0.5), 3, o.hz - 0.4, 0.16, 7, 0.16);
    m.soft().paint(ORANGE, 0.03).box(s * (o.hx + 1.5), 5.9, o.hz - 0.4, 1.9, 1.1, 0.08).hard();
  }
}
