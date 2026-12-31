import { clearsRamp, rideRoad } from '../sim/pilot';
import { DT } from '../sim/tuning';
import { World, type Obstacle } from '../sim/world';
import { rideAlong } from './cuts';
import { generateMap, type MapData } from './map';
import { solidify } from './shape/solidify';
import { roadless, type MapSpec } from './spec';

export interface Found { map: MapData; attempt: number; roadTicks: number; world: World }

/** Shortcuts the robot must manage before a map is good enough, and what each has to gain, in seconds. */
const PROVEN = 2;
/** After this many attempts one has to do, or nobody would wait for the map. */
const PATIENCE = 6;
const GAIN = 1.2;

/** The map for a spec: the first attempt the robot can ride to the goal, by the road and by at least two shortcuts. The game and the server both ask here. */
export function findMap(spec: MapSpec, log?: (why: string) => void): Found {
  for (let attempt = 0; attempt < 300; attempt++) {
    const map = generateMap(spec, attempt);
    if (!map) {
      log?.('layout');
      continue;
    }
    const world = proveRamps(map);
    const { ticks, why } = rideRoad(map, world);
    if (ticks !== null) {
      let proven = 0;
      for (const c of map.cuts) {
        const r = rideRoad(map, world, rideAlong(map.road, map.gaps, c), ticks * DT);
        if (r.ticks === null) {
          log?.(`${c.kind} ${r.why}`);
          // Nobody can tell from the take-off that a jump is too far, so one that is spoils the map.
          if (c.jumps.length > 0) proven = -99;
        } else if ((c.saves = (ticks - r.ticks) * DT) > GAIN) proven++;
      }
      if (roadless(map.layout) || proven >= (attempt < PATIENCE ? PROVEN : attempt < PATIENCE * 4 ? 1 : 0)) return { map, attempt, roadTicks: ticks, world };
      log?.('shortcuts');
    } else log?.(why);
    world.dispose();
  }
  throw new Error(`No map found for seed ${spec.seed}`);
}

/** Takes away every ramp out in the country that the robot can't clear, fast or a little slower. */
function proveRamps(map: MapData): World {
  const world = new World(map);
  const own = (o: Obstacle): boolean => map.gaps.some((g) => (g.x - o.x) ** 2 + (g.z - o.z) ** 2 < 100);
  const bad = map.obstacles.filter((o) => o.look === 'ramp' && !own(o) && !(clearsRamp(world, o, 34) && clearsRamp(world, o, 30)));
  if (bad.length === 0) return world;
  world.dispose();
  map.props = map.props.filter((p) => p.kind !== 'wreck' || !bad.some((o) => (p.x - o.x) ** 2 + (p.z - o.z) ** 2 < 100));
  solidify(map, map.obstacles.slice(0, map.placed).filter((o) => !bad.includes(o)));
  return new World(map);
}
