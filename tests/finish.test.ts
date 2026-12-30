import { expect, it } from 'vitest';
import { dailySpec } from '../src/gen/spec';
import { BikeSim } from '../src/sim/bike';
import { World } from '../src/sim/world';
import { flat, idle, make } from './helpers';

const goal = { x: 10, z: 20, heading: 0.7, y: 0, half: 7, high: 10 };
const [fx, fz] = [Math.sin(goal.heading), Math.cos(goal.heading)];

/** Flies at the arch from 12 m away, `side` metres off its middle and `up` metres above the ground as it gets there. */
function pass(side: number, up: number, way = 1, from = -12): boolean {
  const world = flat();
  world.data.goal = goal;
  const sim = new BikeSim(world);
  const s = sim.s;
  const speed = 40 * way;
  const t = Math.abs(from) / 40;
  Object.assign(s, { x: goal.x + fx * from * way + fz * side, z: goal.z + fz * from * way - fx * side, y: up + 11 * t * t, heading: goal.heading + (way < 0 ? Math.PI : 0), vx: fx * speed, vz: fz * speed, vy: 0, speed: 40, grounded: up > 0 ? 0 : 1 });
  const input = { ...idle(), throttle: 1 };
  for (let k = 0; k < 48; k++) sim.step(input);
  world.dispose();
  return sim.finished;
}

it('counts when you ride or fly through the arch, from either side', () => {
  expect([pass(0, 0), pass(0, 5), pass(0, 9.5), pass(6.7, 5), pass(-6.7, 5), pass(0, 5, -1)]).toEqual([true, true, true, true, true, true]);
});
it('does not count over it, round it, or when you come down just behind it', () => {
  expect([pass(0, 10.6), pass(0, 25), pass(7.4, 5), pass(-7.4, 5), pass(0, 0, 1, 1)]).toEqual([false, false, false, false, false]);
});
it('stands on the ground you ride on, wherever the race ends', () => {
  for (let day = 1; day <= 12; day++) {
    const { map } = make(dailySpec(day));
    const world = new World(map);
    const { goal: g } = map;
    world.gather(g.x, g.z, 2);
    expect(Math.abs(world.groundHeight(g.x, g.z, g.y + 1.2) - g.y), `day ${day}, ${map.ends.goal}`).toBeLessThan(0.5);
    world.dispose();
  }
}, 120000);
