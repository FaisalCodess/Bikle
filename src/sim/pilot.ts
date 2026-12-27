import type { MapData } from '../gen/map';
import { heading, radiusAt } from '../gen/road';
import { BikeSim, Ev } from './bike';
import { clamp, sampleCurve } from './dmath';
import type { SimInput } from './input';
import { DT, TUNING, TURN_CURVE } from './tuning';
import type { World } from './world';

const STEP = 4;

/** A careful robot that keeps to the road. Every map must let it finish before anyone may play it. */
export class Pilot {
  private readonly limit: Float32Array;
  private at = 6;
  readonly input: SimInput = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false };

  constructor(private readonly map: MapData) {
    const n = map.road.length / 2;
    this.limit = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // Fastest speed whose tightest turn still fits this corner.
      const r = Math.min(radiusAt(map.road, i), radiusAt(map.road, Math.min(n - 4, i + 2)));
      let v = TUNING.maxSpeed;
      while (v > 12 && v / sampleCurve(TURN_CURVE, v) > r * 0.8) v -= 1;
      this.limit[i] = v;
    }
    for (let i = n - 2; i >= 0; i--) this.limit[i] = Math.min(this.limit[i], Math.sqrt(this.limit[i + 1] ** 2 + 2 * 13 * STEP));
    // Take gaps flat out.
    for (const g of map.gaps) for (let i = g.at - 10; i < g.at + 2; i++) this.limit[i] = TUNING.maxSpeed;
  }

  think(sim: BikeSim): SimInput {
    const s = sim.s;
    const { road, gaps } = this.map;
    const n = road.length / 2;
    let best = 1e9;
    let from = this.at;
    for (let i = Math.max(0, this.at - 30); i < Math.min(n, this.at + 24); i++) {
      const d = (road[i * 2] - s.x) ** 2 + (road[i * 2 + 1] - s.z) ** 2;
      if (d < best) (best = d), (from = i);
    }
    this.at = from;
    const to = Math.min(n - 1, from + 2 + Math.round((s.speed * 0.36) / STEP));
    let e = heading(road[to * 2] - s.x, road[to * 2 + 1] - s.z) - s.heading;
    e -= Math.floor(e / 6.283185307179586 + 0.5) * 6.283185307179586;
    const i = this.input;
    i.steer = clamp(-e * 3.2, -1, 1);
    const v = this.limit[Math.min(n - 1, from + 1)];
    i.throttle = s.speed < v ? 1 : 0;
    i.brake = s.grounded && s.speed > v + 1.5 ? 1 : 0;
    i.jump = false;
    if (s.grounded) for (const g of gaps) {
      const along = (s.x - g.x) * g.dx + (s.z - g.z) * g.dz;
      if (along > -5 && along < 1 && Math.abs((s.x - g.x) * g.dz - (s.z - g.z) * g.dx) < 12) i.jump = true;
    }
    return i;
  }
}

/** Ride the whole road. `ticks` is null if the robot crashed, got wet or ran out of time. */
export function rideRoad(map: MapData, world: World): { ticks: number | null; why: string } {
  const sim = new BikeSim(world);
  const pilot = new Pilot(map);
  let why = 'too slow';
  const limit = 120 / DT;
  for (let k = 0; k < limit; k++) {
    sim.step(pilot.think(sim));
    for (let e = 0; e < sim.evCount; e++) {
      const t = sim.evType[e] as Ev;
      if (t === Ev.Crash || t === Ev.Drown) {
        why = `${t === Ev.Crash ? 'crash' : 'water'} at ${sim.s.x.toFixed(0)},${sim.s.y.toFixed(1)},${sim.s.z.toFixed(0)}`;
        k = limit;
        break;
      }
    }
    if (sim.finished) {
      world.reset();
      return { ticks: sim.clock, why: '' };
    }
  }
  world.reset();
  return { ticks: null, why };
}
