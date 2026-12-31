import { dsin, dcos } from '../../sim/dmath';
import { terrainAt, type Obstacle } from '../../sim/world';
import { LOOKS } from '../looks';
import type { MapData } from '../map';
import { landmarkSolids } from './landmark';
import { drawProp } from './props';
import { drawArch, drawRampLegs, drawStart } from './roadside';
import { NOTHING } from './shapes';
import { Solids } from './solids';

/** Gives a map its obstacles: the ones that were `placed`, and everything you can hit of what is built on it. */
export function solidify(map: MapData, placed: Obstacle[]): void {
  map.obstacles = placed.slice();
  map.placed = placed.length;
  const m = new Solids(map.obstacles);
  const ground = (x: number, z: number): number => terrainAt(map, x, z);
  for (const p of map.props) drawProp(p, LOOKS[map.theme], map, m, NOTHING, ground);
  for (const o of placed) if (o.look === 'ramp') drawRampLegs(m, o, map.gaps);
  drawArch(m, map);
  drawStart(m, map, ground);
  landmarkSolids(m, map.landmark);
  // The arms of a cactus, and the crooked trunks: a straight post stands for the rest.
  for (const t of map.trees) {
    m.hard().frame(t.x, ground(t.x, t.z), t.z, t.yaw, t.scale);
    if (t.kind === 4) m.beam(0.2, 1.5, 0, 1.2, 1.8, 0, 0.42).beam(1.02, 1.6, 0, 1.05, 2.9, 0, 0.4).beam(-0.2, 2, 0, -1, 2.24, 0.1, 0.38).beam(-0.85, 2.05, 0.1, -0.9, 3, 0.1, 0.36);
    else if (t.kind === 5) m.beam(0.1, 1.9, 0, 1.2, 3, -0.26, 0.2).beam(0, 1.6, 0, -0.95, 2.46, 0.43, 0.18);
    else if (t.kind === 7) m.beam(0.1, 1.6, 0, 1.1, 2.9, 0.3, 0.24).beam(0.1, 1.6, 0, -0.9, 2.9, -0.2, 0.24);
  }
}

/** Thickness and height of each kind of trunk, and how far a palm leans, for a tree of scale 1. */
const TRUNKS: Record<number, [r: number, h: number, lean: number]> = { 0: [0.29, 3.4, 0], 1: [0.21, 4.4, 0], 2: [0.24, 2.6, 0], 3: [0.22, 5.2, 0], 4: [0.35, 3.6, 0], 5: [0.24, 3, 0.08], 6: [0.2, 4.8, 0.24], 7: [0.26, 2.6, 0.05], 8: [0.14, 4.2, 0.05] };

export function trunkOf(kind: number, x: number, y: number, z: number, yaw: number, scale: number): Obstacle {
  const [r, h, lean] = TRUNKS[kind] ?? TRUNKS[0];
  return { kind: 'tree', x: x + dcos(yaw) * lean * scale, z: z - dsin(yaw) * lean * scale, y: y + (h / 2 - 0.2) * scale, hx: r * scale, hy: (h / 2) * scale, hz: r * scale, yaw: 0, pitch: 0, breakable: false };
}
