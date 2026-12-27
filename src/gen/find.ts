import { rideRoad } from '../sim/pilot';
import { World } from '../sim/world';
import { generateMap, type MapData } from './map';
import type { MapSpec } from './spec';

export interface Found { map: MapData; attempt: number; roadTicks: number; world: World }

/** The map for a spec: the first attempt the robot can ride to the goal. The game and the server both ask here. */
export function findMap(spec: MapSpec, log?: (why: string) => void): Found {
  for (let attempt = 0; attempt < 300; attempt++) {
    const map = generateMap(spec, attempt);
    if (!map) {
      log?.('layout');
      continue;
    }
    const world = new World(map);
    const { ticks, why } = rideRoad(map, world);
    if (ticks !== null) return { map, attempt, roadTicks: ticks, world };
    log?.(why);
    world.dispose();
  }
  throw new Error(`No map found for seed ${spec.seed}`);
}
