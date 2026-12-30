import { describe, expect, it } from 'vitest';
import { layoutOf, roadless } from '../src/gen/spec';
import { BikeSim, Ev } from '../src/sim/bike';
import { World, type Obstacle } from '../src/sim/world';
import { make } from './helpers';

const lip = (o: Obstacle): { x: number; z: number; dx: number; dz: number } => {
  const dx = Math.sin(o.yaw);
  const dz = Math.cos(o.yaw);
  return { x: o.x + dx * o.hz, z: o.z + dz * o.hz, dx, dz };
};

const seeds = Array.from({ length: 40 }, (_, i) => 300 + i * 15485863).filter((s) => !roadless(layoutOf(s)));

describe('ramps', () => {
  for (let batch = 0; batch < 4; batch++) {
    it(`can all be cleared by jumping at full speed, batch ${batch + 1}`, () => {
      const bad: string[] = [];
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const seed = seeds[batch * 8 + i];
        const { map } = make({ seed });
        const world = new World(map);
        for (const o of map.obstacles) {
          if (o.look !== 'ramp') continue;
          n++;
          const k = lip(o);
          const sim = new BikeSim(world);
          const s = sim.s;
          const start = { x: k.x - k.dx * 32, z: k.z - k.dz * 32 };
          Object.assign(s, { x: start.x, z: start.z, y: world.terrainHeight(start.x, start.z), heading: o.yaw, speed: 34, vx: 34 * k.dx, vz: 34 * k.dz });
          for (let t = 0; t < 700; t++) {
            const a = (s.x - k.x) * k.dx + (s.z - k.z) * k.dz;
            sim.step({ steer: 0, throttle: 1, brake: 0, boost: false, drift: false, jump: a > -2.5 && a < 0, flip: 0 });
            let dead = false;
            for (let e = 0; e < sim.evCount; e++) if (sim.evType[e] === Ev.Drown || sim.evType[e] === Ev.Crash) dead = true;
            if (dead) bad.push(`${seed} at ${a.toFixed(0)} m`);
            if (dead || (s.grounded && a > 12)) break;
          }
        }
        world.dispose();
      }
      expect(bad, `${n} ramps`).toEqual([]);
      expect(n).toBeGreaterThan(7);
    }, 60000);
  }
});
