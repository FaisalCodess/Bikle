import { paintMap } from './build';
import type { MapData } from './map';
import { roadless } from './spec';

/** What the menu shows of a map before all of it is built: the picture from above, and what is drawn on it. */
export interface Look {
  picture: Uint8ClampedArray;
  start: { x: number; z: number };
  goal: { x: number; z: number };
  /** The road from the start to the goal, x and z in turn. None where there is no road: that way is yours to find. */
  road: Float32Array | null;
  roadTicks: number;
}

export function roadLine({ road, spawn, goal, layout }: MapData): Float32Array | null {
  if (roadless(layout)) return null;
  const near = (p: { x: number; z: number }): number => {
    let [best, far] = [0, Infinity];
    for (let i = 0; i < road.length / 2; i++) {
      const d = (road[i * 2] - p.x) ** 2 + (road[i * 2 + 1] - p.z) ** 2;
      if (d < far) (far = d), (best = i);
    }
    return best;
  };
  return road.slice(near(spawn) * 2, near(goal) * 2 + 2);
}

export const lookOf = (map: MapData, roadTicks: number): Look => ({ picture: paintMap(map), start: { x: map.spawn.x, z: map.spawn.z }, goal: { x: map.goal.x, z: map.goal.z }, road: roadLine(map), roadTicks });
