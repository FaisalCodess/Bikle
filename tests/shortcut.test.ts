import { expect, it } from 'vitest';
import { World, type Obstacle } from '../src/sim/world';
import { rideShortcut } from './cutter';
import { make } from './helpers';

const lip = (o: Obstacle): { x: number; z: number; dx: number; dz: number } => {
  const dx = Math.sin(o.yaw);
  const dz = Math.cos(o.yaw);
  return { x: o.x + dx * o.hz, z: o.z + dz * o.hz, dx, dz };
};

it('cutting across beats the road by a good margin', () => {
  const saved: number[] = [];
  const why: string[] = [];
  for (let i = 0; i < 8; i++) {
    const { map, ticks } = make({ seed: 300 + i * 15485863, difficulty: 'normal' });
    const world = new World(map);
    const rivers: ReturnType<typeof lip>[][] = [];
    for (const k of map.obstacles.filter((o) => o.look === 'ramp' && o.yaw === 0).map(lip).sort((a, b) => a.z - b.z)) {
      const g = rivers.at(-1);
      if (g && k.z - g[0].z < 90) g.push(k);
      else rivers.push([k]);
    }
    let routes: ReturnType<typeof lip>[][] = [[]];
    for (const g of rivers) routes = routes.flatMap((c) => g.map((k) => [...c, k]));
    let best = Infinity;
    for (const c of routes) {
      const legs = c.flatMap((k) => [{ x: k.x, z: k.z - 34 }, { x: k.x, z: k.z, ramp: { dx: 0, dz: 1 } }]);
      // Unlimited tries, like everyone: from tight lines to careful ones.
      for (const care of [1.3, 1.8, 2.4, 3.2, 4]) {
        const r = rideShortcut(map, world, [...legs, { x: map.goal.x, z: map.goal.z + 6 }], care);
        if (r.ticks === null) why.push(`${map.layout} ${r.why}`);
        best = Math.min(best, r.ticks ?? Infinity);
      }
    }
    if (best < Infinity) saved.push((ticks - best) / 120);
    world.dispose();
  }
  console.log(`shortcut robot finished ${saved.length} of 8, saving ${saved.map((s) => s.toFixed(1)).join(', ')} s. ${why.length} tries failed`);
  expect(saved.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...saved)).toBeGreaterThan(4);
}, 30000);
