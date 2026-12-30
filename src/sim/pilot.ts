import type { MapData } from '../gen/map';
import { heading, radiusAt } from '../gen/road';
import { BikeSim, Ev } from './bike';
import { clamp, dcos, dsin, sampleCurve } from './dmath';
import type { SimInput } from './input';
import { DT, TUNING, TURN_CURVE } from './tuning';
import type { Obstacle, World } from './world';

const STEP = 4;

/** Somewhere to ride. `narrow` marks points where the robot must keep closer to the line. */
export interface Way { road: Float32Array; gaps: MapData['gaps']; narrow?: [number, number] }

/** A careful robot that keeps to the road. Every map must let it finish before anyone may play it. */
export class Pilot {
  private readonly limit: Float32Array;
  private at = 6;
  readonly input: SimInput = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };

  constructor(private readonly map: Way) {
    const n = map.road.length / 2;
    const [n0, n1] = map.narrow ?? [n, n];
    this.limit = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // Fastest speed whose tightest turn still fits this corner.
      const r = Math.min(radiusAt(map.road, i), radiusAt(map.road, Math.min(n - 4, i + 2)));
      let v = TUNING.maxSpeed;
      while (v > 12 && v / sampleCurve(TURN_CURVE, v) > r * (i >= n0 && i <= n1 ? 0.62 : 0.8)) v -= 1;
      this.limit[i] = v;
    }
    for (let i = n - 2; i >= 0; i--) this.limit[i] = Math.min(this.limit[i], Math.sqrt(this.limit[i + 1] ** 2 + 2 * 13 * STEP));
    // Take gaps flat out.
    for (const g of map.gaps) if (!g.pace) for (let i = Math.max(0, g.at - 10); i < g.at + 2; i++) this.limit[i] = TUNING.maxSpeed;
    // A short hop has to be taken gently, or you sail over what you are aiming for.
    for (const g of map.gaps) if (g.pace) for (let i = Math.max(0, g.at - 40); i < g.at + 2; i++) this.limit[i] = Math.min(this.limit[i], Math.sqrt(g.pace * g.pace + 2 * 13 * STEP * Math.max(0, g.at - 2 - i)));
  }

  think(sim: BikeSim): SimInput {
    const s = sim.s;
    const { road, gaps, narrow } = this.map;
    const n = road.length / 2;
    let best = 1e9;
    let from = this.at;
    for (let i = Math.max(0, this.at - 30); i < Math.min(n, this.at + 24); i++) {
      const d = (road[i * 2] - s.x) ** 2 + (road[i * 2 + 1] - s.z) ** 2;
      if (d < best) (best = d), (from = i);
    }
    this.at = from;
    const to = Math.min(n - 1, from + 2 + Math.round((s.speed * (narrow && from >= narrow[0] && from <= narrow[1] ? 0.2 : 0.36)) / STEP));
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

/** Ride the whole road, or the way given instead. `ticks` is null if the robot crashed, got wet or ran out of time. */
export function rideRoad(map: MapData, world: World, way: Way = map, seconds = 120): { ticks: number | null; why: string } {
  const sim = new BikeSim(world);
  const pilot = new Pilot(way);
  let why = 'too slow';
  const limit = seconds / DT;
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

/** Goes straight at a ramp from 32 metres back and jumps off its end. True if the bike comes down on its wheels and stays on them. */
export function clearsRamp(world: World, o: Obstacle, speed: number): boolean {
  const [dx, dz] = [dsin(o.yaw), dcos(o.yaw)];
  const [lx, lz] = [o.x + dx * o.hz, o.z + dz * o.hz];
  const sim = new BikeSim(world);
  const s = sim.s;
  const [x, z] = [lx - dx * 32, lz - dz * 32];
  Object.assign(s, { x, z, y: world.terrainHeight(x, z), heading: o.yaw, speed, vx: speed * dx, vz: speed * dz });
  const input: SimInput = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  let fine = false;
  let landed = Infinity;
  for (let k = 0; k < 800 && !fine; k++) {
    const a = (s.x - lx) * dx + (s.z - lz) * dz;
    input.jump = a > -2.5 && a < 0;
    sim.step(input);
    let over = false;
    for (let e = 0; e < sim.evCount; e++) over ||= sim.evType[e] === Ev.Crash || sim.evType[e] === Ev.Drown;
    if (over) break;
    if (s.grounded && a > 12) landed = Math.min(landed, a);
    fine = a > landed + 6;
  }
  world.reset();
  return fine;
}
