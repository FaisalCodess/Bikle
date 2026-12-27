import { heading, type MapData } from '../src/gen/map';
import { BikeSim, Ev } from '../src/sim/bike';
import { clamp } from '../src/sim/dmath';
import type { SimInput } from '../src/sim/input';
import type { World } from '../src/sim/world';

/**
 * A reckless robot that leaves the road, takes the ramps and dodges what it can see.
 * It proves that shortcuts are real.
 */
export function rideShortcut(map: MapData, world: World, legs: { x: number; z: number; ramp?: { dx: number; dz: number } }[], care = 1.3): { ticks: number | null; why: string; crashes: number } {
  const sim = new BikeSim(world);
  const s = sim.s;
  const input: SimInput = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false, jump: false };
  let at = 0;
  let want = s.heading;
  const wrap = (a: number): number => a - Math.round(a / 6.283185307179586) * 6.283185307179586;
  for (let k = 0; k < 120 * 60; k++) {
    let t = legs[at];
    if (t.ramp ? (s.x - t.x) * t.ramp.dx + (s.z - t.z) * t.ramp.dz > 1 : (s.x - t.x) ** 2 + (s.z - t.z) ** 2 < 100) if (at < legs.length - 1) t = legs[++at];
    if (k % 6 === 0 && s.grounded) {
      const to = heading(t.x - s.x, t.z - s.z);
      let best = 1e9;
      const seen = map.obstacles.filter((o) => Math.abs(o.x - s.x) < 47 && Math.abs(o.z - s.z) < 47);
      for (let c = 0; c < 23; c++) {
        const a = to + (c % 2 ? 1 : -1) * Math.ceil(c / 2) * 0.09;
        const fx = Math.sin(a);
        const fz = Math.cos(a);
        let cost = Math.abs(wrap(a - to)) * 1.2 + Math.abs(wrap(a - s.heading)) * 0.4;
        const reach = Math.min(44, Math.sqrt((t.x - s.x) ** 2 + (t.z - s.z) ** 2));
        for (const o of seen) {
          if (o.breakable || (o.kind === 'deck' && t.ramp && (o.x - t.x) ** 2 + (o.z - t.z) ** 2 < 200)) continue;
          const along = (o.x - s.x) * fx + (o.z - s.z) * fz;
          if (along < 0 || along > reach) continue;
          if (Math.abs((o.x - s.x) * fz - (o.z - s.z) * fx) < Math.max(o.hx, o.hz) + care) cost += 3 - along / 25;
        }
        // Water and cliffs in the way, unless a ramp is about to deal with them
        for (let d = 8; d < reach; d += 6) if (world.terrainHeight(s.x + fx * d, s.z + fz * d) < 0.3) cost += 2.5;
          else if (world.terrainHeight(s.x + fx * d, s.z + fz * d) - world.terrainHeight(s.x + fx * (d - 5), s.z + fz * (d - 5)) > 4) cost += 2.5;
        if (cost < best) (best = cost), (want = a);
      }
    }
    input.steer = clamp(-wrap(want - s.heading) * 3, -1, 1);
    input.jump = false;
    if (t.ramp && s.grounded) {
      const along = (s.x - t.x) * t.ramp.dx + (s.z - t.z) * t.ramp.dz;
      if (along > -4 && Math.abs((s.x - t.x) * t.ramp.dz - (s.z - t.z) * t.ramp.dx) < 6) input.jump = true;
    }
    sim.step(input);
    for (let e = 0; e < sim.evCount; e++) {
      if (sim.evType[e] === Ev.Crash) return { ticks: null, why: `crash ${s.x.toFixed(0)},${s.z.toFixed(0)} leg ${at}`, crashes: 1 };
      if (sim.evType[e] === Ev.Drown) return { ticks: null, why: `water ${s.x.toFixed(0)},${s.z.toFixed(0)} leg ${at}`, crashes: 0 };
    }
    if (sim.finished) return { ticks: sim.clock, why: '', crashes: 0 };
  }
  return { ticks: null, why: `slow ${s.x.toFixed(0)},${s.z.toFixed(0)} leg ${at}`, crashes: 0 };
}
