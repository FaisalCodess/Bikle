import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { findMap } from '../src/gen/find';
import type { MapData } from '../src/gen/map';
import type { MapSpec } from '../src/gen/spec';
import { BikeSim } from '../src/sim/bike';
import type { SimInput } from '../src/sim/input';
import { DT } from '../src/sim/tuning';
import { World, type Obstacle, type WorldData } from '../src/sim/world';

await RAPIER.init();

export function flat(obstacles: Obstacle[] = [], shape?: (x: number, z: number) => number, cells = 420): World {
  const heights = new Float32Array((cells + 1) ** 2);
  if (shape) for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = shape((i - cells / 2) * 1.5, (j - cells / 2) * 1.5);
  const data: WorldData = { cells, cellSize: 1.5, heights, surface: new Uint8Array(cells * cells).fill(1), obstacles, water: [], spawn: { x: 0, z: -290, heading: 0 } };
  return new World(data);
}
export const idle = (): SimInput => ({ steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 });

export function ride(sim: BikeSim, seconds: number, input: Partial<SimInput>, onTick?: (sim: BikeSim) => void): void {
  const i = { ...idle(), ...input };
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    sim.step(i);
    onTick?.(sim);
  }
}
/** Rides until `done`, and fails instead of hanging if that never happens. */
export function until(sim: BikeSim, done: () => boolean, input: Partial<SimInput>, onTick?: (sim: BikeSim) => void): void {
  for (let k = 0; !done(); k++) {
    if (k > 40 / DT) throw new Error('condition not met in 40 s: ' + JSON.stringify(sim.s));
    ride(sim, DT, input, onTick);
  }
}
/** Collects events as they happen. */
export function recorder(): { list: [number, number][]; tick: (s: BikeSim) => void; has: (t: number) => boolean } {
  const list: [number, number][] = [];
  return { list, has: (t) => list.some((e) => e[0] === t), tick: (s) => { for (let e = 0; e < s.evCount; e++) list.push([s.evType[e], s.evValue[e]]); } };
}

/** A map as the game would serve it. */
export function make(spec: MapSpec): { map: MapData; ticks: number; tries: number; log: string[] } {
  const log: string[] = [];
  const { map, attempt, roadTicks, world } = findMap(spec, (why) => log.push(why));
  world.dispose();
  return { map, ticks: roadTicks, tries: attempt + 1, log };
}
