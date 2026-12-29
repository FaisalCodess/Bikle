import { describe, expect, it } from 'vitest';
import { rideAlong } from '../src/gen/cuts';
import { DIFFICULTIES, layoutOf, roadless } from '../src/gen/spec';
import { rideRoad } from '../src/sim/pilot';
import { World } from '../src/sim/world';
import { shortestHops, shortestWay } from './cutter';
import { make } from './helpers';

const all = Array.from({ length: 200 }, (_, i) => 300 + i * 15485863);
const roads = all.filter((s) => !roadless(layoutOf(s)));
const bare = all.filter((s) => roadless(layoutOf(s)));

describe('built shortcuts beat the road', () => {
  for (const difficulty of DIFFICULTIES) {
    it(difficulty, () => {
      const best: number[] = [];
      const kinds = new Set<string>();
      let two = 0;
      for (let i = 0; i < 6; i++) {
        const { map, ticks } = make({ seed: roads[i], difficulty });
        const world = new World(map);
        const saved = map.cuts.flatMap((c) => {
          const r = rideRoad(map, world, rideAlong(map.road, map.gaps, c));
          // Jumps you can't make must never be on the map.
          if (c.jumps.length > 0) expect(r.ticks, `${map.layout} ${c.kind}: ${r.why}`).not.toBeNull();
          if (r.ticks === null || r.ticks > ticks - 144) return [];
          kinds.add(c.kind);
          return [(ticks - r.ticks) / 120];
        });
        if (saved.length > 1) two++;
        best.push(Math.max(0, ...saved));
        world.dispose();
      }
      console.log(`${difficulty}: best shortcuts save ${best.map((s) => s.toFixed(1)).join(', ')} s. ${[...kinds].join(' ')}`);
      expect(Math.min(...best)).toBeGreaterThan(1);
      expect(Math.max(...best)).toBeGreaterThan(5);
      expect(two).toBeGreaterThan(3);
      expect(kinds.size).toBeGreaterThan(2);
    }, 60000);
  }
});

it('there are shorter ways than the road that nobody built', () => {
  const saved: number[] = [];
  let flown = 0;
  for (let i = 0; i < 8; i++) {
    const { map } = make({ seed: roads[i], difficulty: 'normal' });
    const world = new World(map);
    // The middle of every shortcut is out of bounds.
    const walls = map.cuts.flatMap((c) => Array.from({ length: Math.max(0, Math.ceil(c.path.length / 4) - 8) }, (_, k) => [c.path[(k * 2 + 8) * 2], c.path[(k * 2 + 8) * 2 + 1], c.half + 5]));
    const way = shortestWay(map, world, (x, z) => walls.some(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 < r * r));
    expect(way.metres, map.layout).toBeLessThan(Infinity);
    saved.push(1 - way.metres / ((map.ends.free[1] - map.ends.free[0]) * 4));
    flown += way.ramps;
    world.dispose();
  }
  console.log(`across country without the shortcuts: ${saved.map((s) => `${Math.round(s * 100)}%`).join(', ')} shorter, over ${flown} ramps`);
  expect(saved.filter((s) => s > 0.1).length).toBeGreaterThan(4);
}, 60000);

it('islands without a road have a quicker way across than the long way round', () => {
  const saved: number[] = [];
  for (let i = 0; i < 8; i++) {
    const { map } = make({ seed: bare[i], difficulty: DIFFICULTIES[i % 4] });
    const world = new World(map);
    saved.push(1 - shortestHops(map, world, 32) / ((map.ends.free[1] - map.ends.free[0]) * 4));
    world.dispose();
  }
  console.log(`hopping across: ${saved.map((s) => `${Math.round(s * 100)}%`).join(', ')} shorter`);
  expect(saved.filter((s) => s > 0.1).length).toBeGreaterThan(5);
}, 60000);
